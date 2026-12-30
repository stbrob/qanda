// Each session is one append-only file of JSON events. Memory holds the current state, rebuilt from the file on start.
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, truncate, unlink, type FileHandle } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cloudTerms, isRude } from './words.ts';

/** Hours from going live until a session is deleted. */
export const HOURS = Number(process.env.RETENTION_HOURS || 72);
if (!(HOURS >= 1 && HOURS <= 8760)) throw new Error('RETENTION_HOURS must be from 1 to 8760');
export const LIFETIME = HOURS * 3600_000;
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export type Config = { title: string; target: number; talkMin: number; qaMin: number; blocked: string[]; links: { name: string; url: string }[] };
export type QuestionDef = { type: 'open' | 'two' | 'four' | 'rank' | 'stars' | 'pulse'; text: string; opts: string[]; max: number; hide: boolean; goal?: number; secs?: number };
export type Value = number | string | number[]; // a rank is the item numbers, most important first
export type Question = QuestionDef & { id: string; block: string; revealed: boolean; done?: boolean; hidden: Set<string>; answers: Map<number, Value[]> };
export type Person = { id: number; name: string; colour: string; dev: string };
export type Ask = { id: number; p: number; name: string; text: string; when: 'now' | 'end'; t: number; done: boolean };
export type Origin = { ip: string; port: string; dev: string; ua: string };
type Event = { t: number; k: string; [key: string]: any };

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const ALPHABET = '23456789bcdfghjkmnpqrstvwxyz'; // no vowels or look-alikes
export const CODE = new RegExp(`^[${ALPHABET}]{6}$`);

export class Session {
  code: string; file: string;
  owner = ''; deck = ''; started = 0; seed = 0; // the seed keeps the presenter's link the same when a session is cleared
  hold = false;
  cfg: Config = { title: '', target: 0, talkMin: 0, qaMin: 0, blocked: [], links: [] };
  questions = new Map<string, Question>();
  people = new Map<number, Person>();
  byDevice = new Map<string, Person>();
  names = new Set<string>();
  asks: Ask[] = [];
  shown = ''; isOpen = false;
  endsAt = 0; // when the open question runs out of time, or 0 for no limit
  adhoc = ''; adhocOn = false; // the question chosen for the ad hoc slide, and whether that slide is on screen
  prompt: { id: number; block: string; what: 'links' | 'ask'; link: number } | null = null; // the page a slide has opened on every phone; link counts from 1, 0 for none
  timer: { phase: 'talk' | 'qa'; at: number } | null = null;
  private hash = ''; private fh!: FileHandle; private broken = false;
  private pending: string[] = []; private next: Promise<void> | null = null; private writing: Promise<void> = Promise.resolve();

  constructor(dir: string, code: string) { this.code = code; this.file = join(dir, code + '.jsonl'); }

  get expires() { return this.started + LIFETIME; }
  get ended() { return Date.now() >= this.expires; }

  async load() {
    if (existsSync(this.file)) {
      const raw = await readFile(this.file);
      const end = raw.lastIndexOf(10) + 1; // a torn last line was never acknowledged, so drop it
      if (end < raw.length) await truncate(this.file, end);
      const { events, intact, hash } = Session.parse(raw.subarray(0, end).toString());
      if (!intact) console.error(`session ${this.code}: the event log has been altered`);
      events.forEach(e => this.apply(e));
      this.hash = hash;
    }
    this.fh = await open(this.file, 'a', 0o600);
    return this;
  }

  static parse(text: string) {
    let hash = '', intact = true;
    const events: Event[] = [];
    for (const line of text.split('\n')) {
      if (!line) continue;
      const m = /^\{"h":"([0-9a-f]{64})","e":(.*)\}$/.exec(line);
      if (!m) { intact = false; continue; }
      if (sha(hash + m[2]) !== m[1]) intact = false;
      hash = m[1];
      events.push(JSON.parse(m[2]));
    }
    return { events, intact, hash };
  }

  /** Records an event. Resolves once it is safely on disk. */
  commit(k: string, data: Record<string, unknown> = {}): Promise<void> {
    if (this.broken) throw new HttpError(503, 'Answers cannot be saved right now.');
    const e: Event = { t: Date.now(), k, ...data };
    const body = JSON.stringify(e);
    this.hash = sha(this.hash + body); // each record seals the one before it
    this.pending.push(`{"h":"${this.hash}","e":${body}}\n`);
    this.apply(e);
    // Writes that arrive while the disk is busy share the next one.
    if (!this.next) {
      this.next = this.writing.catch(() => {}).then(async () => {
        this.next = null;
        const data = this.pending.join('');
        this.pending = [];
        try { await this.fh.appendFile(data); await this.fh.datasync(); }
        catch (err) { this.broken = true; console.error(`session ${this.code}: write failed`, err); throw new HttpError(503, 'Answers cannot be saved right now.'); }
      });
      this.writing = this.next;
    }
    return this.next;
  }

  private apply(e: Event) {
    const q = e.q ? this.questions.get(e.q) : undefined;
    switch (e.k) {
      case 'live': this.owner = e.owner; this.deck = e.deck; this.started = e.t; this.seed = e.seed ?? e.t; this.cfg = e.cfg; break;
      case 'config': this.cfg = e.cfg; break;
      case 'question': {
        // An edited question replaces the old one unless people have already answered it.
        for (const old of this.questions.values()) if (old.block === e.block && !old.answers.size && old.id !== this.shown) this.questions.delete(old.id);
        this.questions.set(e.id, { ...e.def, id: e.id, block: e.block, revealed: !e.def.hide, hidden: new Set(), answers: new Map() });
        break;
      }
      case 'tune': if (q) { q.goal = e.goal; q.secs = e.secs; q.hide = e.hide; if (!q.answers.size) q.revealed = !e.hide; } break;
      case 'drop': this.questions.delete(e.q); if (this.adhoc === e.q) this.adhoc = ''; break;
      case 'adhoc': this.adhoc = e.q; break;
      case 'slide': this.adhocOn = e.on; break;
      case 'open':
        this.prompt = null; this.shown = e.q; this.isOpen = true; this.endsAt = q?.secs ? e.t + q.secs * 1000 : 0;
        if (q) { if (q.done || !q.answers.size) q.revealed = !q.hide; q.done = false; } // a fresh countdown hides the results again
        break;
      case 'time': // time is up: stop taking answers and show the results
        this.isOpen = false;
        if (q) { q.revealed = true; q.done = q.answers.size > 0; } // with no answers, such as in a rehearsal, it can start afresh
        break;
      case 'view': this.prompt = null; this.shown = e.q; this.isOpen = false; break; // back on the slide of a finished question
      case 'prompt':
        this.prompt = e.what ? { id: e.t, block: e.block, what: e.what, link: e.link } : null;
        if (e.what) this.isOpen = false;
        break;
      case 'close': this.isOpen = false; break;
      case 'reveal': if (q) q.revealed = e.on; break;
      case 'word': if (q) e.on ? q.hidden.add(e.word) : q.hidden.delete(e.word); break;
      case 'join': {
        const p = { id: e.p, name: e.name, colour: e.colour, dev: e.dev };
        this.people.set(p.id, p); this.byDevice.set(p.dev, p); this.names.add(p.name.toLowerCase());
        break;
      }
      case 'name': { const p = this.people.get(e.p); if (p) { this.names.delete(p.name.toLowerCase()); p.name = e.name; this.names.add(p.name.toLowerCase()); } break; }
      case 'answer': if (q) { const a = q.answers.get(e.p) ?? []; a[e.slot] = e.v; q.answers.set(e.p, a); } break;
      case 'ask': this.asks.push({ id: e.id, p: e.p, name: e.name, text: e.text, when: e.when, t: e.t, done: false }); break;
      case 'done': { const a = this.asks.find(a => a.id === e.id); if (a) a.done = e.on; break; }
      case 'timer': this.timer = e.phase ? { phase: e.phase, at: e.t } : null; break;
      case 'hold': this.hold = e.on; break;
    }
  }

  questionId(block: string, d: QuestionDef) { return sha(JSON.stringify([block, d.type, d.text, d.opts, d.max])).slice(0, 12); }

  uniqueName(name: string, self?: string) {
    if (!this.names.has(name.toLowerCase()) || name.toLowerCase() === self?.toLowerCase()) return name;
    for (let n = 2; ; n++) if (!this.names.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`;
  }

  results(q: Question) {
    if (q.type === 'rank') { // average place of each item, best first
      const sums = q.opts.map(() => 0), n = q.answers.size;
      for (const [v] of q.answers.values()) (v as number[]).forEach((item, place) => { sums[item] += place + 1; });
      return { places: n ? sums.map((t, i) => [i, t / n]).sort((a, b) => a[1] - b[1] || a[0] - b[0]) : [] };
    }
    if (q.type !== 'open') {
      const counts = q.opts.map(() => 0);
      for (const [v] of q.answers.values()) counts[v as number]++;
      return { counts };
    }
    const tally = new Map<string, number>();
    let total = 0;
    for (const list of q.answers.values()) {
      const mine = new Set<string>(); // one person repeating a word counts once
      for (const a of list) { total++; for (const w of cloudTerms(String(a))) mine.add(w); }
      for (const w of mine) tally.set(w, (tally.get(w) ?? 0) + 1);
    }
    const words = [...tally].filter(([w]) => !q.hidden.has(w) && !isRude(w, this.cfg.blocked))
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 40);
    return { words, total };
  }

  async history() { await this.writing.catch(() => {}); return Session.parse(await readFile(this.file, 'utf8')); }
  /** Takes no more events and lets go of the file. */
  async retire() { this.broken = true; await this.writing.catch(() => {}); await this.fh.close().catch(() => {}); }
  async destroy() { await this.retire(); await unlink(this.file); }
}

export class Store {
  dir: string; sessions = new Map<string, Session>(); private secret = '';
  constructor(dir: string) { this.dir = dir; }

  async start() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const f = join(this.dir, 'secret');
    if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 });
    this.secret = readFileSync(f, 'utf8').trim();
    for (const name of await readdir(this.dir)) {
      const code = name.replace(/\.jsonl$/, '');
      if (name === code || !CODE.test(code)) continue;
      const s = await new Session(this.dir, code).load();
      if (s.started) this.sessions.set(code, s); else await s.destroy();
    }
    await this.purge();
    return this;
  }

  presenterKey(s: Session) { return createHmac('sha256', this.secret).update(`${s.code}:${s.seed}`).digest('base64url').slice(0, 32); }

  async create(owner: string, deck: string, cfg: Config) {
    let code: string;
    do code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); while (this.sessions.has(code));
    const s = await new Session(this.dir, code).load();
    await s.commit('live', { owner, deck, cfg });
    this.sessions.set(code, s);
    return s;
  }

  /** Deletes the people, answers and student questions, and keeps the code, settings and the presenter's own questions. */
  async clear(old: Session) {
    const s = new Session(this.dir, old.code), file = s.file;
    s.file = join(this.dir, old.code + '.new'); // built beside the old file, then swapped in, so a crash leaves one or the other
    await rm(s.file, { force: true });
    await s.load();
    s.commit('live', { owner: old.owner, deck: old.deck, cfg: old.cfg, seed: old.seed }).catch(() => {});
    for (const q of new Map([...old.questions.values()].map(q => [q.block, q])).values()) { // the latest version of each
      const { type, text, opts, max, hide, goal, secs } = q;
      s.commit('question', { id: q.id, block: q.block, def: { type, text, opts, max, hide, goal, secs } }).catch(() => {});
    }
    if (s.questions.has(old.adhoc)) s.commit('adhoc', { q: old.adhoc }).catch(() => {});
    await s.commit('cleared', { people: old.people.size });
    await old.retire();
    await rename(s.file, file); s.file = file;
    this.sessions.set(s.code, s);
    return s;
  }

  current(owner: string): Session | null {
    let best: Session | null = null;
    for (const s of this.sessions.values()) if (s.owner === owner && !s.ended && (!best || s.started >= best.started)) best = s;
    return best;
  }

  /** Deletes the whole file for sessions past their time limit, unless they are kept for an investigation. */
  async purge(onEnd: (s: Session) => void = () => {}) {
    for (const s of [...this.sessions.values()]) {
      if (!s.ended) continue;
      onEnd(s);
      if (s.hold) continue;
      this.sessions.delete(s.code);
      await s.destroy().catch(err => console.error(`session ${s.code}: could not be deleted`, err));
    }
  }
}
