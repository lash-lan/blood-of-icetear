// The Storyteller: one small background worker per adventure, kept by
// Cloudflare (a "Durable Object"). It writes each reply on its own clock, so
// the reply no longer depends on the player's phone staying connected.
//
//   /start  save the player's line (or their change to the last one), begin
//           the reply, and stream it back
//   /watch  stream the reply being written, from its first word, or answer
//           204 if nothing is being written (the app then reads what was saved)
//   /write  the same as /start, for a writing-room conversation (writer.js)
//   /paint  paint one picture for the art room and look it over afterwards,
//           or only look it over (art.js). Also paints a character asked for
//           in a story (photos.js). Nothing is streamed
//
// The reply itself is written from an "alarm", which Cloudflare runs to the
// end (up to 15 minutes) even if nobody is watching, and runs again if its
// server restarts partway.

import { DurableObject } from 'cloudflare:workers';
import { db, ensure } from './db.js';
import { foldIfNeeded } from './prompt.js';
import { writeReply, NOTE, END } from './reply.js';
import { writeAnswer } from './writer.js';
import { paint, fail, check } from './art.js';
import { dropOrphan, preparePhoto } from './photos.js';

// A reply still marked as being written after this long has failed somehow.
// It stops blocking new lines.
const STALE_MS = 5 * 60 * 1000;
const enc = new TextEncoder();
const STREAM_HEADERS = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' };

export class Storyteller extends DurableObject {
  // The reply being written right now: everything sent so far (so a phone
  // that comes back can be given it all), and the phones watching.
  live = null;
  folding = false;

  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/start' && request.method === 'POST') return this.start(await request.json());
    if (pathname === '/write' && request.method === 'POST') return this.write(await request.json());
    if (pathname === '/paint' && request.method === 'POST') return this.paint(await request.json());
    if (pathname === '/watch') return this.watch();
    return new Response('Unknown request.', { status: 404 });
  }

  async start({ sessionId, text, begin, regenerate, edit }) {
    const storage = this.ctx.storage;
    // Only one reply at a time. Checking and claiming happen together: nothing
    // else reaches this object between the two.
    const old = await storage.get('job');
    if (old && Date.now() - old.created < STALE_MS) {
      return Response.json({ error: 'The storyteller is still finishing the last reply.' }, { status: 409 });
    }
    const job = { id: crypto.randomUUID(), sessionId, begin: !text && !!begin, created: Date.now(), afterId: 0 };
    await storage.put('job', job);
    try {
      await ensure();
      const d = db();
      if (edit) {
        // The player changed their last line. The reply to it goes, and the
        // line is rewritten where it stands, so the pictures and the scene
        // tied to it stay where they were. Lines already folded into the
        // summary cannot be changed.
        if (!text) throw new Error('the changed line is empty.');
        const line = await d.prepare("SELECT m.id FROM st_messages m JOIN st_sessions s ON s.id = m.session_id WHERE m.session_id = ?1 AND m.role = 'user' AND m.id > s.summarized_upto ORDER BY m.id DESC LIMIT 1")
          .bind(sessionId).first();
        if (!line) throw new Error('there is no recent line of yours to change.');
        await d.prepare('DELETE FROM st_messages WHERE session_id = ?1 AND id > ?2').bind(sessionId, line.id).run();
        await d.prepare('UPDATE st_messages SET content = ?2 WHERE id = ?1').bind(line.id, text).run();
      } else {
        if (regenerate) {
          const last = await d.prepare('SELECT id, role FROM st_messages WHERE session_id = ?1 ORDER BY id DESC LIMIT 1').bind(sessionId).first();
          if (last?.role === 'assistant') await d.prepare('DELETE FROM st_messages WHERE id = ?1').bind(last.id).run();
        }
        if (text) {
          await d.prepare("INSERT INTO st_messages (session_id, role, content, created) VALUES (?1, 'user', ?2, ?3)").bind(sessionId, text, Date.now()).run();
        }
      }
      // Remember where the adventure stood, so a rerun after a server restart
      // can tell whether the reply was already saved.
      const top = await d.prepare('SELECT MAX(id) AS id FROM st_messages WHERE session_id = ?1').bind(sessionId).first();
      job.afterId = top?.id ?? 0;
      await storage.put('job', job);
      await storage.setAlarm(Date.now());
    } catch (e) {
      await storage.delete('job');
      return Response.json({ error: `Your line could not be saved: ${e?.message || e}` }, { status: 500 });
    }
    return this.listen(this.liveFor(job));
  }

  // The writing room uses the same machinery, one worker per conversation.
  async write({ chatId, text, image = '', docName = '', docText = '' }) {
    const storage = this.ctx.storage;
    const old = await storage.get('job');
    if (old && Date.now() - old.created < STALE_MS) {
      return Response.json({ error: 'Still finishing the last answer.' }, { status: 409 });
    }
    const job = { kind: 'writer', id: crypto.randomUUID(), chatId, created: Date.now(), afterId: 0 };
    await storage.put('job', job);
    try {
      await ensure();
      const d = db();
      if (text || image || docText) {
        await d.prepare("INSERT INTO st_writer_msgs (chat_id, role, content, image, doc_name, doc_text, created) VALUES (?1, 'user', ?2, ?3, ?4, ?5, ?6)")
          .bind(chatId, text, image, docName, docText, Date.now()).run();
        const title = (text || (image ? 'A picture' : `About ${docName}`)).replace(/\s+/g, ' ').slice(0, 70);
        await d.prepare("UPDATE st_writer_chats SET updated = ?2, title = CASE WHEN title = '' THEN ?3 ELSE title END WHERE id = ?1")
          .bind(chatId, Date.now(), title).run();
      }
      const top = await d.prepare('SELECT MAX(id) AS id FROM st_writer_msgs WHERE chat_id = ?1').bind(chatId).first();
      job.afterId = top?.id ?? 0;
      await storage.put('job', job);
      await storage.setAlarm(Date.now());
    } catch (e) {
      await storage.delete('job');
      return Response.json({ error: `Your message could not be saved: ${e?.message || e}` }, { status: 500 });
    }
    return this.listen(this.liveFor(job));
  }

  // The art room: one worker per picture. The page looks in the database to
  // see when it is finished.
  async paint({ artId, only, photoId }) {
    if (await this.ctx.storage.get('job')) return Response.json({ ok: true });
    await this.ctx.storage.put('job', { kind: 'art', artId, only, photoId, sent: false, created: Date.now() });
    await this.ctx.storage.setAlarm(Date.now());
    return Response.json({ ok: true });
  }

  async paintNow(job) {
    const storage = this.ctx.storage;
    try {
      // A rerun after a server restart. Venice may already have been paid for
      // this picture, so say so rather than quietly paying a second time.
      if (job.only === 'check') { /* it is already painted */ }
      else if (job.sent) await fail(job.artId, 'The server restarted while this was being painted. Try it again.');
      else {
        // For a story, first work out who was asked for and how they look now.
        let given;
        if (job.photoId) {
          try { given = await preparePhoto(job.photoId); } catch (e) { await fail(job.artId, e?.message || e); }
        }
        await storage.put('job', { ...job, sent: true });
        if (given || !job.photoId) await paint(job.artId, given);
        if (job.photoId) await dropOrphan(job.photoId, job.artId);
      }
      // Only looks if a check was asked for, and only at a finished picture.
      await check(job.artId);
    } catch { /* the page marks it as failed after a few minutes */ }
    await storage.deleteAll();
  }

  async watch() {
    const job = await this.ctx.storage.get('job');
    if (!job || Date.now() - job.created >= STALE_MS) return new Response(null, { status: 204 });
    return this.listen(this.liveFor(job));
  }

  liveFor(job) {
    if (this.live?.id !== job.id) this.live = { id: job.id, log: '', listeners: new Set(), done: false };
    return this.live;
  }

  // A stream for one phone: everything so far, then each new piece as it comes.
  listen(live) {
    const { readable, writable } = new TransformStream();
    const w = writable.getWriter();
    if (live.log) w.write(enc.encode(live.log)).catch(() => live.listeners.delete(w));
    if (live.done) w.close().catch(() => {});
    else live.listeners.add(w);
    return new Response(readable, { headers: STREAM_HEADERS });
  }

  emit(live, piece) {
    live.log += piece;
    const bytes = enc.encode(piece);
    // A phone that has gone away just stops being written to.
    for (const w of live.listeners) w.write(bytes).catch(() => live.listeners.delete(w));
  }

  finish(live) {
    live.done = true;
    for (const w of live.listeners) w.close().catch(() => {});
    live.listeners.clear();
  }

  async alarm() {
    const storage = this.ctx.storage;
    const job = await storage.get('job');
    if (!job) return;
    if (job.kind === 'art') return this.paintNow(job);
    const live = this.liveFor(job);
    let after = null;
    try {
      await ensure();
      // If this is a rerun and the reply was saved the first time, do not write a second one.
      const writer = job.kind === 'writer';
      const saved = await db().prepare(writer
        ? "SELECT id FROM st_writer_msgs WHERE chat_id = ?1 AND role = 'assistant' AND id > ?2 LIMIT 1"
        : "SELECT id FROM st_messages WHERE session_id = ?1 AND role = 'assistant' AND id > ?2 LIMIT 1")
        .bind(writer ? job.chatId : job.sessionId, job.afterId).first();
      if (!saved && writer) await writeAnswer(job, (piece) => this.emit(live, piece));
      else if (!saved) after = await writeReply(job, (piece) => this.emit(live, piece));
      // Free the adventure for the next line before telling the phone, which
      // may send one straight away.
      await storage.delete('job');
      this.emit(live, END);
    } catch (e) {
      // Caught here so Cloudflare does not rerun the whole reply. Without the
      // end marker, the app asks what was actually kept and offers to try again.
      await storage.delete('job').catch(() => {});
      this.emit(live, NOTE + `The storyteller ran into a problem on the server: ${e?.message || e}`);
    } finally {
      this.finish(live);
    }
    // Once the adventure runs long, older lines are folded into the running
    // summary. That takes half a minute, so it happens after the reply, on
    // the side, and never holds up the next one.
    if (after) this.ctx.waitUntil(this.fold(after.session, after.settings));
  }

  async fold(session, settings) {
    if (this.folding) return;
    this.folding = true;
    try {
      await foldIfNeeded(session, settings);
    } catch {
      // It tries again after the next reply.
    } finally {
      this.folding = false;
    }
  }
}
