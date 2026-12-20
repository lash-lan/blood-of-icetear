// Talking to OpenRouter, in the three ways the stories need:
// plain text, strict JSON, and a reply that streams in word by word.
//
// The key is the site's existing OPENROUTER_API_KEY, read from Cloudflare at
// run time and never written anywhere else.

import { env } from 'cloudflare:workers';
import { logUsage } from './db.js';

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

function headers() {
  const key = env.OPENROUTER_API_KEY;
  if (!key) throw new Error('No OpenRouter key is set on the server yet.');
  return {
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
    'HTTP-Referer': 'https://bloodoficetear.com',
    'X-Title': 'Blood of Icetear Stories',
  };
}

/**
 * Which model to ask. With backups (a comma-separated list), OpenRouter is
 * given them all in order and moves to the next by itself when one is busy,
 * rate-limited or down, before a single word is written.
 */
function route(model, backups) {
  const list = [model, ...String(backups || '').split(',').map((m) => m.trim()).filter((m) => m && m !== model)].slice(0, 3);
  return list.length > 1 ? { models: list } : { model };
}

async function call(body, purpose, timeoutMs) {
  // Ask OpenRouter to report what each call cost, for the Usage tab.
  const res = await fetch(ENDPOINT, {
    method: 'POST', headers: headers(), body: JSON.stringify({ ...body, usage: { include: true } }),
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    const why = data?.error?.message || `OpenRouter answered ${res.status}`;
    throw new Error(why);
  }
  const text = data.choices?.[0]?.message?.content ?? '';
  await logUsage(data.model || body.model || body.models?.[0], purpose || 'other', data.usage);
  return { text: typeof text === 'string' ? text : '', usage: data.usage ?? null };
}

/** effort is how long a model that thinks before answering may think: low, medium or high. */
export async function askText(model, messages, { maxTokens = 1500, temperature = 0.4, purpose, timeoutMs, backups, effort } = {}) {
  return call({ ...route(model, backups), messages, max_tokens: maxTokens, temperature, ...(effort ? { reasoning: { effort } } : {}) }, purpose, timeoutMs);
}

/** Pull the first JSON object out of a reply, forgiving code fences and chatter. */
export function readJSON(text) {
  const t = String(text).replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ }
  }
  throw new Error('The model did not answer in readable JSON.');
}

export async function askJSON(model, messages, { maxTokens = 6000, temperature = 0.2, purpose, timeoutMs } = {}) {
  const body = { model, messages, max_tokens: maxTokens, temperature, response_format: { type: 'json_object' } };
  try {
    const { text, usage } = await call(body, purpose, timeoutMs);
    return { data: readJSON(text), usage };
  } catch (e) {
    // Some models refuse the JSON switch outright. Ask once more without it.
    if (!/json|response_format/i.test(String(e.message))) throw e;
    delete body.response_format;
    const { text, usage } = await call(body, purpose, timeoutMs);
    return { data: readJSON(text), usage };
  }
}

/** Start a streamed reply. Returns OpenRouter's own response, body unread. */
export async function askStream(model, messages, { maxTokens = 700, temperature = 0.85, waitMs = 30000, backups } = {}) {
  // Give up if the reply has not even started within waitMs. (Only the start:
  // once it is streaming, the reader decides how long a silence is too long.)
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error('The storyteller did not start answering in time.')), waitMs);
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    signal: ctl.signal,
    headers: headers(),
    body: JSON.stringify({
      ...route(model, backups), messages, max_tokens: maxTokens, temperature, stream: true,
      // The last piece of the stream then carries the cost of the reply.
      usage: { include: true },
      // Gentle pressure against the same phrases coming round again and again,
      // which is what long role play otherwise drifts into.
      frequency_penalty: 0.3, presence_penalty: 0.2,
    }),
  }).finally(() => clearTimeout(timer));
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error?.message || `OpenRouter answered ${res.status}`);
  }
  return res;
}
