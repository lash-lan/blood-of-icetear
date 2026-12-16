// The Storyteller: one small background worker per adventure, kept by
// Cloudflare (a "Durable Object"). It writes each reply on its own clock, so
// the reply no longer depends on the player's phone staying connected.
//
//   /start  save the player's line, begin the reply, and stream it back
//   /watch  stream the reply being written, from its first word, or answer
//           204 if nothing is being written (the app then reads what was saved)
//
// The reply itself is written from an "alarm", which Cloudflare runs to the
// end (up to 15 minutes) even if nobody is watching, and runs again if its
// server restarts partway.

import { DurableObject } from 'cloudflare:workers';
import { db, ensure } from './db.js';
import { foldIfNeeded } from './prompt.js';
import { writeReply, NOTE, END } from './reply.js';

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
    if (pathname === '/watch') return this.watch();
    return new Response('Unknown request.', { status: 404 });
  }

  async start({ sessionId, text, begin, regenerate }) {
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
      if (regenerate) {
        const last = await d.prepare('SELECT id, role FROM st_messages WHERE session_id = ?1 ORDER BY id DESC LIMIT 1').bind(sessionId).first();
        if (last?.role === 'assistant') await d.prepare('DELETE FROM st_messages WHERE id = ?1').bind(last.id).run();
      }
      if (text) {
        await d.prepare("INSERT INTO st_messages (session_id, role, content, created) VALUES (?1, 'user', ?2, ?3)").bind(sessionId, text, Date.now()).run();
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
    const live = this.liveFor(job);
    let after = null;
    try {
      await ensure();
      // If this is a rerun and the reply was saved the first time, do not write a second one.
      const saved = await db().prepare("SELECT id FROM st_messages WHERE session_id = ?1 AND role = 'assistant' AND id > ?2 LIMIT 1")
        .bind(job.sessionId, job.afterId).first();
      if (!saved) after = await writeReply(job, (piece) => this.emit(live, piece));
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
