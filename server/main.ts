import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { CODE, HOURS, HttpError, Session, Store, sha, type Value, type Config, type Origin, type Person, type Question, type QuestionDef } from './store.ts';
import { COLOURS, clean, isRude, randomIdentity } from './words.ts';
import { manifest } from './manifest.ts';
import { dataCsv, incidentCsv, reportHtml } from './report.ts';

const env = process.env;
const PUBLIC_URL = new URL(env.PUBLIC_URL ?? 'http://localhost:8080').origin;
const ORIGINS = new Set([PUBLIC_URL, ...(env.EXTRA_ORIGINS ?? '').split(',').filter(Boolean)]);
const SECURE = PUBLIC_URL.startsWith('https:');
const COOKIE = SECURE ? '__Host-' : '';
const MAX_PEOPLE = Number(env.MAX_PEOPLE ?? 2500);

// "key" or "name:key,name:key", from a secret file or the environment. Only hashes stay in memory.
const keys = env.CREATOR_KEYS_FILE ? readFileSync(env.CREATOR_KEYS_FILE, 'utf8') : env.CREATOR_KEYS ?? '';
const creators = keys.split(/[,\n]/).map(s => s.trim()).filter(Boolean).map(pair => {
  const i = pair.indexOf(':'), key = pair.slice(i + 1).trim();
  if (key.length < 24) throw new Error('Creator keys must be 24 characters or more');
  return { name: i > 0 ? pair.slice(0, i).trim() : 'main', hash: Buffer.from(sha(key), 'hex') };
});
if (!creators.length) throw new Error('Set CREATOR_KEYS or CREATOR_KEYS_FILE');

const proxies = new BlockList();
for (const p of (env.TRUSTED_PROXIES ?? '').split(',').map(s => s.trim()).filter(Boolean)) {
  const [ip, bits] = p.split('/'), fam = isIP(ip) === 6 ? 'ipv6' : 'ipv4';
  bits ? proxies.addSubnet(ip, Number(bits), fam) : proxies.addAddress(ip, fam);
}

// Some proxies and CDNs put the visitor's address in a header of their own, such as cf-connecting-ip.
const IP_HEADER = (env.CLIENT_IP_HEADER || 'x-forwarded-for').toLowerCase();
const MANIFEST = SECURE ? manifest(PUBLIC_URL, env.ADDIN_ID, env.ADDIN_NAME || undefined) : '';

const store = await new Store(env.DATA_DIR ?? './data').start();

// ---- small helpers ----
type Bucket = { n: number; t: number };
const buckets = new Map<string, Bucket>();
/** Token bucket: `burst` at once, then `perSec`. */
function limit(key: string, burst: number, perSec: number) {
  const now = Date.now(), b = buckets.get(key) ?? { n: burst, t: now };
  b.n = Math.min(burst, b.n + (now - b.t) / 1000 * perSec); b.t = now;
  buckets.set(key, b);
  if (b.n < 1) throw new HttpError(429, 'Too many tries. Wait a moment and try again.');
  b.n--;
}
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a), 'hex'), Buffer.from(sha(b), 'hex'));
const cookies = (req: IncomingMessage) => Object.fromEntries((req.headers.cookie ?? '').split(/; */).map(c => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
const setCookie = (res: ServerResponse, name: string, value: string) =>
  res.appendHeader('set-cookie', `${COOKIE}${name}=${value}; Path=/; Max-Age=${Math.round(HOURS * 3600)}; HttpOnly; SameSite=Lax${SECURE ? '; Secure' : ''}`);

function origin(req: IncomingMessage, dev = ''): Origin {
  let ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''), port = String(req.socket.remotePort ?? '');
  if (isIP(ip) && proxies.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')) {
    // Only the last entry was written by our own proxy; earlier ones can be made up by the client.
    const last = String(req.headers[IP_HEADER] ?? '').split(',').pop()!.trim();
    if (isIP(last)) ip = last;
    port = /^\d{1,5}$/.test(String(req.headers['x-real-port'])) ? String(req.headers['x-real-port']) : '';
  }
  return { ip, port, dev, ua: clean(req.headers['user-agent'], 300) };
}

async function body(req: IncomingMessage): Promise<any> {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send JSON.');
  if (!ORIGINS.has(req.headers.origin ?? '')) throw new HttpError(403, 'Wrong origin.');
  const parts: Buffer[] = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 16384) throw new HttpError(413, 'Too large.'); parts.push(c); }
  try { const v = JSON.parse(Buffer.concat(parts).toString()); if (v && typeof v === 'object') return v; } catch {}
  throw new HttpError(400, 'Not valid JSON.');
}
function send(res: ServerResponse, data: unknown, status = 200) {
  const s = JSON.stringify(data);
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(s) }).end(s);
}

// ---- live updates (server-sent events) ----
type Rooms = Map<string, Set<ServerResponse>>;
const students: Rooms = new Map(), presenters: Rooms = new Map(), slides: Rooms = new Map();
const streamsOf = new WeakMap<Person, ServerResponse[]>();
const frame = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;

function stream(req: IncomingMessage, res: ServerResponse, rooms: Rooms, key: string, first: unknown) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }); // tells nginx not to buffer
  // A spread of retry times stops everyone reconnecting at the same instant.
  res.write(`retry: ${2000 + Math.floor(Math.random() * 4000)}\n` + frame(first));
  let room = rooms.get(key);
  if (!room) rooms.set(key, room = new Set());
  room.add(res);
  res.on('close', () => { room.delete(res); if (!room.size && rooms.get(key) === room) rooms.delete(key); });
}
function push(rooms: Rooms, key: string, text: string) {
  for (const res of rooms.get(key) ?? []) res.writableLength > 1_000_000 ? res.destroy() : res.write(text);
}
setInterval(() => { for (const r of [students, presenters, slides]) for (const k of r.keys()) push(r, k, ':\n\n'); }, 25_000).unref();

/** Milliseconds, not a clock time, because phone clocks can be wrong. */
const timeLeft = (s: Session) => s.isOpen && s.endsAt ? Math.max(0, s.endsAt - Date.now()) : null;
const forStudents = (s: Session) => {
  const q = s.isOpen ? s.questions.get(s.shown) : null;
  return { title: s.cfg.title, links: s.cfg.links, prompt: s.prompt && { id: s.prompt.id, what: s.prompt.what, link: s.prompt.link }, q: q ? { id: q.id, type: q.type, text: q.text, opts: q.opts, max: q.max, secs: q.secs, left: timeLeft(s) } : null };
};
const forMe = (s: Session, p: Person) => ({
  name: p.name, colour: COLOURS[p.colour], answers: Object.fromEntries([...s.questions.values()].filter(q => q.answers.has(p.id)).map(q => [q.id, q.answers.get(p.id)])),
});
const view = (s: Session, q: Question | undefined, always: boolean) => q ? {
  id: q.id, block: q.block, type: q.type, text: q.text, opts: q.opts, max: q.max, goal: q.goal, secs: q.secs, left: timeLeft(s), open: s.isOpen, revealed: q.revealed,
  answered: q.answers.size, results: always || q.revealed ? s.results(q) : null,
} : null;
const brief = (q: Question | undefined) => q ? { id: q.id, type: q.type, text: q.text, opts: q.opts, max: q.max, goal: q.goal, secs: q.secs } : null;
/** For the end slide: "At the end" questions not marked done, oldest first, without names. Rude ones stay on the presenter's phone. */
const forEnd = (s: Session) => s.asks.filter(a => a.when === 'end' && !a.done && !isRude(a.text, s.cfg.blocked)).slice(0, 60).map(a => ({ id: a.id, text: a.text }));
const forSlide = (s: Session | null) => s ? {
  now: Date.now(), code: s.code, deck: s.deck, url: `${PUBLIC_URL}/${s.code}`, presenterUrl: `${PUBLIC_URL}/p#${s.code}.${store.presenterKey(s)}`,
  title: s.cfg.title, target: s.cfg.target, joined: s.people.size, expires: s.expires, hours: HOURS, q: view(s, s.questions.get(s.shown), false), adhoc: brief(s.questions.get(s.adhoc)), end: forEnd(s), links: s.cfg.links,
} : { now: Date.now(), code: null };
const isAdhoc = (q: Question) => q.block.startsWith('adhoc-');
const forPresenter = (s: Session) => ({
  now: Date.now(), code: s.code, title: s.cfg.title, joined: s.people.size, target: s.cfg.target, talkMin: s.cfg.talkMin, qaMin: s.cfg.qaMin, timer: s.timer,
  q: view(s, s.questions.get(s.shown), true), hidden: [...(s.questions.get(s.shown)?.hidden ?? [])],
  questions: [...s.questions.values()].map(q => ({ id: q.id, text: q.text, answered: q.answers.size })),
  adhoc: { on: s.adhocOn, chosen: s.adhoc, list: [...s.questions.values()].filter(isAdhoc).map(q => ({ id: q.id, text: q.text, answered: q.answers.size })) },
  asks: s.asks.slice(-300).map(a => a.when === 'end' && isRude(a.text, s.cfg.blocked) ? { ...a, off: true } : a), // off: kept off the end slide
});

// Slides and presenters get at most four updates a second, however fast answers arrive.
const waiting = new Set<Session>();
function changed(s: Session) {
  if (waiting.has(s)) return;
  waiting.add(s);
  setTimeout(() => {
    waiting.delete(s);
    if (store.sessions.get(s.code) !== s) return; // cleared or deleted meanwhile
    if (presenters.has(s.code)) push(presenters, s.code, frame(forPresenter(s)));
    if (slides.has(s.owner) && store.current(s.owner) === s) push(slides, s.owner, frame(forSlide(s)));
  }, 250);
}
const tellStudents = (s: Session) => { arm(s); push(students, s.code, frame(forStudents(s))); changed(s); };

// Ends the open question when its time is up. The short grace lets answers sent in the last moment arrive.
const GRACE = 700, clocks = new Map<Session, NodeJS.Timeout>();
function arm(s: Session) {
  clearTimeout(clocks.get(s)); clocks.delete(s);
  if (!s.isOpen || !s.endsAt || s.ended) return;
  clocks.set(s, setTimeout(() => {
    clocks.delete(s);
    if (!s.isOpen || s.ended) return;
    try { s.commit('time', { q: s.shown }).catch(() => {}); } catch { return; } // a failed write is already logged
    tellStudents(s);
  }, Math.max(0, s.endsAt + GRACE - Date.now())));
}
for (const s of store.sessions.values()) arm(s); // carry on after a restart

// ---- who is asking ----
function findSession(code: string, req: IncomingMessage) {
  const s = CODE.test(code) ? store.sessions.get(code) : undefined;
  if (!s) { limit('code:' + origin(req).ip, 200, 2); throw new HttpError(404, 'This session was not found. Check the address or scan the code again.'); }
  if (s.ended) throw new HttpError(410, 'This session has ended.');
  return s;
}
const device = (req: IncomingMessage) => cookies(req)[COOKIE + 'qd'] ?? '';
function me(s: Session, req: IncomingMessage) {
  const token = device(req), p = token && s.byDevice.get(sha(token).slice(0, 16));
  if (!p) throw new HttpError(401, 'Join the session first.');
  return p;
}
function presenter(s: Session, req: IncomingMessage) {
  if (!same(cookies(req)[`${COOKIE}qp_${s.code}`] ?? '', store.presenterKey(s))) throw new HttpError(401, 'Scan the presenter code in PowerPoint again.');
}
function creator(req: IncomingMessage) {
  const hash = Buffer.from(sha((req.headers.authorization ?? '').replace(/^Bearer /, '')), 'hex');
  let name = '';
  for (const c of creators) if (timingSafeEqual(c.hash, hash)) name = c.name;
  if (!name) { limit('key:' + origin(req).ip, 10, 0.1); throw new HttpError(401, 'That creator key was not recognised.'); }
  return name;
}

// ---- checking what the plugin sends ----
const int = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.round(Number(v)) || 0));
function config(v: any): Config {
  const links = (Array.isArray(v?.links) ? v.links : []).slice(0, 5).map((l: any) => {
    let url = clean(l?.url, 500);
    if (!url) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
    let u: URL;
    try { u = new URL(url); } catch { throw new HttpError(400, `This link is not a web address: ${url}`); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, 'Links must start with https:// or http://');
    return { name: clean(l?.name, 60) || u.hostname, url: u.href };
  }).filter(Boolean) as Config['links'];
  const blocked = (Array.isArray(v?.blocked) ? v.blocked : []).slice(0, 200).map((w: unknown) => clean(w, 40).toLowerCase()).filter(Boolean);
  return { title: clean(v?.title, 100), target: int(v?.target, MAX_PEOPLE), talkMin: int(v?.talkMin, 600), qaMin: int(v?.qaMin, 600), blocked, links };
}
const OPTIONS: Record<string, [number, number]> = { open: [0, 0], two: [2, 2], four: [4, 4], stars: [5, 5], rank: [2, 8], pulse: [0, 0] };
function questionDef(d: any): QuestionDef {
  const type = String(d?.type), [least, most] = Object.hasOwn(OPTIONS, type) ? OPTIONS[type] : [1, 0];
  const text = clean(d?.text, 200), opts = (Array.isArray(d?.opts) ? d.opts : []).slice(0, most).map((o: unknown) => clean(o, 80));
  if (!text || opts.length < least || opts.some((o: string) => !o)) throw new HttpError(400, 'The question is not complete.');
  const def = { type, text, opts, max: type === 'open' ? Math.max(1, int(d.max, 10)) : 1, hide: d.hide !== false, secs: d.secs == null ? 15 : int(d.secs, 600) } as QuestionDef;
  return type === 'pulse' ? { ...def, opts: ['Thumbs up', 'Thumbs down'], hide: false, goal: int(d.goal, 100) || 80 } : def;
}
function blockId(v: any) {
  const block = String(v?.block ?? '');
  if (!/^[a-z0-9]{8,32}$/.test(block)) throw new HttpError(400, 'Missing block.');
  return block;
}

// ---- actions ----
async function studentAction(s: Session, action: string, b: any, req: IncomingMessage, res: ServerResponse) {
  if (action === 'join') {
    let token = device(req);
    if (!/^[\w-]{22}$/.test(token)) token = randomBytes(16).toString('base64url');
    const dev = sha(token).slice(0, 16), from = origin(req, dev);
    let p = s.byDevice.get(dev);
    if (!p) {
      limit('join:' + from.ip, 2500, 10); // generous: a whole campus can share one address
      if (s.people.size >= MAX_PEOPLE) throw new HttpError(503, 'This session is full.');
      const auto = randomIdentity(), wanted = clean(b.name, 24);
      if (wanted && isRude(wanted, s.cfg.blocked)) throw new HttpError(422, 'Please choose a different name.');
      const colour = Object.hasOwn(COLOURS, String(b.colour)) ? String(b.colour) : auto.colour;
      const saved = s.commit('join', { p: s.people.size + 1, name: s.uniqueName(wanted || auto.name), colour, ...from });
      changed(s);
      await saved;
      p = s.byDevice.get(dev)!;
    }
    setCookie(res, 'qd', token);
    return forMe(s, p);
  }
  const p = me(s, req), from = origin(req, p.dev);
  limit(`act:${s.code}:${p.id}`, 20, 1);
  let saved: Promise<void>;
  if (action === 'name') {
    const name = clean(b.name, 24);
    if (!name || isRude(name, s.cfg.blocked)) throw new HttpError(422, 'Please choose a different name.');
    saved = s.commit('name', { p: p.id, name: s.uniqueName(name, p.name), ...from });
  } else if (action === 'answer') {
    const q = s.questions.get(String(b.q));
    if (!q || !s.isOpen || s.shown !== q.id) throw new HttpError(409, 'This question has closed.');
    const mine = q.answers.get(p.id) ?? [];
    let v: Value, slot = 0;
    if (q.type === 'open') {
      v = clean(b.v, 140); slot = Number(b.slot ?? 0);
      if (!v) throw new HttpError(422, 'Type an answer first.');
      if (!Number.isInteger(slot) || slot < 0 || slot >= q.max || slot > mine.length) throw new HttpError(422, 'You have sent all your answers.');
    } else if (q.type === 'rank') {
      v = b.v; // must name every item exactly once
      if (!Array.isArray(v) || v.length !== q.opts.length || v.some(x => !Number.isInteger(x) || x < 0 || x >= q.opts.length) || new Set(v).size !== v.length) throw new HttpError(422, 'Put every item in order.');
    } else {
      v = b.v;
      if (!Number.isInteger(v) || (v as number) < 0 || (v as number) >= q.opts.length) throw new HttpError(422, 'Choose one of the options.');
    }
    saved = JSON.stringify(mine[slot]) === JSON.stringify(v) ? Promise.resolve() : s.commit('answer', { p: p.id, q: q.id, slot, v, ...from });
  } else if (action === 'ask') {
    limit(`ask:${s.code}:${p.id}`, 4, 0.1);
    const text = clean(b.text, 280);
    if (!text) throw new HttpError(422, 'Type a question first.');
    saved = s.commit('ask', { id: s.asks.length + 1, p: p.id, name: p.name, text, when: b.when === 'end' ? 'end' : 'now', ...from });
  } else throw new HttpError(404, 'Not found.');
  changed(s);
  await saved;
  return forMe(s, p);
}

/** Puts a question on the ad hoc slide. It opens at once if that slide is on screen, otherwise when it is reached. */
function useAdhoc(s: Session, id: string) {
  let saved = s.commit('adhoc', { q: id });
  if (s.adhocOn && !(s.isOpen && s.shown === id)) { saved = s.commit('open', { q: id }); tellStudents(s); }
  return saved;
}

/** A slide came on screen: open its question, or show the results if its time already ran out. */
function present(s: Session, id: string) {
  const done = s.questions.get(id)?.done;
  if (s.shown === id && (s.isOpen || done)) return void changed(s);
  const saved = s.commit(done ? 'view' : 'open', { q: id });
  tellStudents(s);
  return saved;
}

async function presenterAction(s: Session, b: any) {
  const q = s.questions.get(String(b.q ?? s.shown)), on = b.on !== false;
  let saved: Promise<void> | undefined;
  switch (b.do) {
    case 'open': if (q) saved = s.commit('open', { q: q.id }); break;
    case 'close': if (s.isOpen) saved = s.commit('close'); break;
    case 'reveal': if (q) saved = s.commit('reveal', { q: q.id, on }); break;
    case 'word': if (q) saved = s.commit('word', { q: q.id, word: clean(b.word, 40), on }); break;
    case 'add': { // a question written on the phone, for the ad hoc slide
      const list = [...s.questions.values()].filter(isAdhoc), def = questionDef(b.def);
      if (list.length >= 50) throw new HttpError(422, 'You can have up to 50 ad hoc questions.');
      const block = 'adhoc-' + randomBytes(6).toString('hex'), id = s.questionId(block, def);
      saved = s.commit('question', { id, block, def });
      if (b.use === true) saved = useAdhoc(s, id);
      break;
    }
    case 'use': if (q && isAdhoc(q)) saved = useAdhoc(s, q.id); break;
    case 'drop':
      if (!q || !isAdhoc(q)) break;
      if (q.answers.size) throw new HttpError(409, 'This question has answers, so it is kept for the report.');
      if (s.isOpen && s.shown === q.id) { s.commit('close').catch(() => {}); tellStudents(s); }
      saved = s.commit('drop', { q: q.id });
      break;
    case 'done': saved = s.commit('done', { id: Number(b.id), on }); break;
    case 'timer': saved = s.commit('timer', { phase: b.phase === 'talk' || b.phase === 'qa' ? b.phase : null }); break;
    default: throw new HttpError(400, 'Unknown action.');
  }
  b.do === 'open' || b.do === 'close' ? tellStudents(s) : changed(s);
  await saved;
  return { ok: true };
}

const clearing = new Set<string>();
const exports_ = new Map<string, { code: string; kind: string; until: number }>();
async function creatorAction(owner: string, action: string, b: any) {
  const own = () => { const s = store.sessions.get(String(b.code)); if (!s || s.owner !== owner) throw new HttpError(404, 'Session not found.'); return s; };
  if (action === 'live') {
    limit('live:' + owner, 10, 0.02);
    const deck = String(b.deck ?? '');
    if (!/^[a-z0-9]{8,32}$/.test(deck)) throw new HttpError(400, 'Missing deck.');
    const s = await store.create(owner, deck, config(b.cfg));
    push(slides, owner, frame(forSlide(s)));
    return { code: s.code };
  }
  if (action === 'hold') { const s = own(); await s.commit('hold', { on: b.on === true }); return { ok: true }; }
  if (action === 'clear') {
    const old = own();
    if (store.current(owner) !== old) throw new HttpError(409, 'Only the live session can be cleared.');
    if (old.hold) throw new HttpError(409, 'This session is being kept for investigation. Release it first.');
    if (clearing.has(old.code)) throw new HttpError(409, 'Already clearing.');
    clearing.add(old.code);
    try {
      const s = await store.clear(old);
      clearTimeout(clocks.get(old)); clocks.delete(old);
      push(students, s.code, frame({ reset: true })); // phones go back to the joining page
      for (const res of students.get(s.code) ?? []) res.end();
      changed(s);
    } finally { clearing.delete(old.code); }
    return { ok: true };
  }
  if (action === 'export') {
    const s = own(), kind = ['report', 'data', 'incident'].find(k => k === b.kind);
    if (!kind) throw new HttpError(400, 'Unknown export.');
    const token = randomBytes(24).toString('base64url');
    exports_.set(token, { code: s.code, kind, until: Date.now() + 60_000 });
    return { path: '/x/' + token };
  }
  if (action === 'diag') { // local development only
    if (env.DIAG_FILE) appendFileSync(env.DIAG_FILE, JSON.stringify({ t: new Date().toISOString().slice(11, 23), ...b }) + '\n', { mode: 0o600 });
    return { ok: true };
  }
  const s = store.current(owner);
  if (!s) throw new HttpError(409, 'No session is live.');
  if (action === 'config') {
    if (b.deck !== s.deck) throw new HttpError(409, 'Another deck is live.');
    const saved = s.commit('config', { cfg: config(b.cfg) }); tellStudents(s); await saved; return { ok: true };
  }
  if ((action === 'show' || action === 'hide') && b.adhoc === true) {
    const on = action === 'show', mine = s.isOpen && s.shown === s.adhoc;
    let saved = s.adhocOn === on ? undefined : s.commit('slide', { on });
    if (on && s.adhoc) saved = present(s, s.adhoc) ?? saved;
    else if (s.isOpen && (on ? !s.adhoc : mine)) { saved = s.commit('close'); tellStudents(s); }
    else changed(s);
    await saved;
    return { ok: true };
  }
  if ((action === 'show' || action === 'hide') && b.prompt !== undefined) { // a slide that opens a page on every phone
    const block = blockId(b), mine = s.prompt?.block === block;
    let saved: Promise<void> | undefined;
    if (action === 'show') {
      const what = b.prompt?.what, link = int(b.prompt?.link, 5);
      if (what !== 'links' && what !== 'ask') throw new HttpError(400, 'Unknown page.');
      if (!mine || s.prompt!.what !== what || s.prompt!.link !== link) saved = s.commit('prompt', { block, what, link });
    } else if (mine) saved = s.commit('prompt');
    if (saved) tellStudents(s);
    await saved;
    return { ok: true };
  }
  if (action === 'hide') {
    const q = s.questions.get(s.shown);
    if (s.isOpen && q?.block === b.block) { const saved = s.commit('close'); tellStudents(s); await saved; }
    return { ok: true };
  }
  if (action === 'question' || action === 'show') {
    const block = blockId(b), def = questionDef(b.def), id = s.questionId(block, def);
    let saved: Promise<void> | undefined;
    const known = s.questions.get(id);
    if (!known) saved = s.commit('question', { id, block, def });
    else if (known.goal !== def.goal || known.hide !== def.hide || known.secs !== def.secs) saved = s.commit('tune', { q: id, goal: def.goal, hide: def.hide, secs: def.secs });
    if (action === 'show') saved = present(s, id) ?? saved; else changed(s);
    await saved;
    return { id };
  }
  throw new HttpError(404, 'Not found.');
}

// ---- files ----
const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2', png: 'image/png' };
const files = new Map<string, { type: string; raw: Buffer; gz: Buffer | null; etag: string }>();
const root = fileURLToPath(new URL('../public', import.meta.url));
for (const f of readdirSync(root, { recursive: true, withFileTypes: true })) {
  const type = TYPES[f.name.split('.').pop()!];
  if (!f.isFile() || !type) continue;
  const full = join(f.parentPath, f.name), raw = readFileSync(full);
  files.set('/' + relative(root, full), { type, raw, gz: /^text/.test(type) ? gzipSync(raw) : null, etag: `"${sha(raw.toString('latin1')).slice(0, 20)}"` });
}
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; ";
const PAGE_CSP = CSP + "frame-ancestors 'none'";
// PowerPoint loads its own script into the plugin page, so that page alone also allows Microsoft's hosts.
const MS = 'https://*.microsoft.com https://*.office.com https://*.office.net https://*.officeapps.live.com';
const PLUGIN_CSP = `default-src 'none'; script-src 'self' https://appsforoffice.microsoft.com https://ajax.aspnetcdn.com; style-src 'self' 'unsafe-inline' ${MS}; font-src 'self'; img-src 'self' data: ${MS}; connect-src 'self' ${MS}; frame-src ${MS}; base-uri 'none'; form-action 'none'; frame-ancestors 'self' ${MS}`;

function file(req: IncomingMessage, res: ServerResponse, path: string) {
  const f = files.get(path);
  if (!f) throw new HttpError(404, 'Not found.');
  const h: Record<string, string> = { 'content-type': f.type, etag: f.etag, vary: 'accept-encoding', 'cache-control': path.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
  if (path.endsWith('.html')) h['content-security-policy'] = path === '/plugin.html' ? PLUGIN_CSP : PAGE_CSP;
  if (req.headers['if-none-match'] === f.etag) return void res.writeHead(304, h).end();
  const gz = f.gz && /\bgzip\b/.test(String(req.headers['accept-encoding']));
  if (gz) h['content-encoding'] = 'gzip';
  const out = gz ? f.gz! : f.raw;
  res.writeHead(200, { ...h, 'content-length': out.length }).end(req.method === 'HEAD' ? undefined : out);
}

// ---- routes ----
async function route(req: IncomingMessage, res: ServerResponse) {
  const path = (req.url ?? '/').split('?')[0], get = req.method === 'GET' || req.method === 'HEAD', post = req.method === 'POST';
  if (!get && !post) throw new HttpError(405, 'Not allowed.');
  const [, api, area, a, b] = path.split('/');
  if (api !== 'api') {
    if (!get) throw new HttpError(405, 'Not allowed.');
    if (path === '/health') return send(res, { ok: true });
    if (path === '/') return file(req, res, '/home.html');
    if (path === '/p') return file(req, res, '/presenter.html');
    if (path === '/manifest.xml') {
      if (!MANIFEST) throw new HttpError(404, 'PowerPoint needs https. Set PUBLIC_URL to an https address first.');
      return void res.writeHead(200, { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'no-cache', 'content-disposition': 'attachment; filename="qanda-manifest.xml"' }).end(req.method === 'HEAD' ? undefined : MANIFEST);
    }
    if (path.startsWith('/x/')) return download(res, path.slice(3));
    return file(req, res, CODE.test(path.slice(1).toLowerCase()) ? '/student.html' : path);
  }
  if (area === 's') {
    const s = findSession(a, req);
    if (post) return send(res, await studentAction(s, b, await body(req), req, res));
    if (b === 'stream') {
      const p = me(s, req), mine = (streamsOf.get(p) ?? []).filter(r => !r.destroyed);
      while (mine.length >= 3) mine.shift()!.destroy();
      streamsOf.set(p, [...mine, res]);
      return stream(req, res, students, s.code, { ...forStudents(s), me: forMe(s, p) });
    }
    if (!b) { let p: Person | null = null; try { p = me(s, req); } catch {} return send(res, { title: s.cfg.title, hours: HOURS, joined: !!p, suggestion: p ? null : (r => ({ ...r, hex: COLOURS[r.colour] }))(randomIdentity()) }); }
  }
  if (area === 'p') {
    if (post && a === 'login') {
      const v = await body(req);
      limit('plogin:' + origin(req).ip, 20, 0.2);
      const s = findSession(String(v.code), req);
      if (!same(String(v.key), store.presenterKey(s))) throw new HttpError(401, 'Scan the presenter code in PowerPoint again.');
      setCookie(res, 'qp_' + s.code, store.presenterKey(s));
      return send(res, { ok: true });
    }
    const s = findSession(a, req);
    presenter(s, req);
    if (post && b === 'do') return send(res, await presenterAction(s, await body(req)));
    if (get && !b) return send(res, { ok: true });
    if (get && b === 'stream') return stream(req, res, presenters, s.code, forPresenter(s));
  }
  if (area === 'c') {
    const owner = creator(req);
    if (post) return send(res, await creatorAction(owner, a, await body(req)));
    if (a === 'stream') return stream(req, res, slides, owner, forSlide(store.current(owner)));
    if (a === 'sessions') return send(res, [...store.sessions.values()].filter(s => s.owner === owner).sort((x, y) => y.started - x.started)
      .map(s => ({ code: s.code, title: s.cfg.title, started: s.started, expires: s.expires, joined: s.people.size, hold: s.hold, ended: s.ended })));
  }
  throw new HttpError(404, 'Not found.');
}

async function download(res: ServerResponse, token: string) {
  const x = exports_.get(token), s = x && store.sessions.get(x.code);
  exports_.delete(token); // each link works once
  if (!x || !s || x.until < Date.now()) throw new HttpError(404, 'This download link has expired. Export again from PowerPoint.');
  const html = x.kind === 'report', text = await (html ? reportHtml : x.kind === 'data' ? dataCsv : incidentCsv)(s);
  res.writeHead(200, {
    'content-type': html ? TYPES.html : 'text/csv; charset=utf-8', 'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    'content-disposition': `attachment; filename="qanda-${s.code}-${x.kind}.${html ? 'html' : 'csv'}"`,
  }).end(text);
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  if (SECURE) res.setHeader('strict-transport-security', 'max-age=31536000');
  try { await route(req, res); } catch (err) {
    const known = err instanceof HttpError;
    if (!known) console.error('request failed', err);
    if (res.headersSent) return void res.destroy();
    if (known && err.status === 413) res.setHeader('connection', 'close');
    send(res, { error: known ? err.message : 'Something went wrong.' }, known ? err.status : 500);
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now - b.t > 600_000) buckets.delete(k);
  for (const [k, x] of exports_) if (x.until < now) exports_.delete(k);
  store.purge(s => { for (const r of [students, presenters]) for (const res of r.get(s.code) ?? []) res.end(); }).catch(err => console.error('purge failed', err));
}, 60_000).unref();

const servers: http.Server[] = [];
const options = { maxHeaderSize: 8192, headersTimeout: 10_000, requestTimeout: 15_000, keepAliveTimeout: 65_000 };
const port = Number(env.PORT ?? 8080);
servers.push(http.createServer(options, handle).listen({ port, host: env.HOST ?? '0.0.0.0', backlog: 4096 }, () => console.log(`listening on ${port} for ${PUBLIC_URL}`)));
// Local development only: PowerPoint needs HTTPS, so a second listener on this computer provides it.
if (env.TLS_PORT) servers.push(https.createServer({ ...options, key: readFileSync(env.TLS_KEY!), cert: readFileSync(env.TLS_CERT!) }, handle).listen(Number(env.TLS_PORT), '127.0.0.1') as unknown as http.Server);

for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => {
  for (const s of servers) s.close();
  setTimeout(() => process.exit(0), 300); // answers are already on disk before they are acknowledged
});
