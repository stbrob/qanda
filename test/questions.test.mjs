import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, existsSync, appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { KEY, client, creator, listen, newDir, startServer } from './helpers.mjs';
import { cloudTerms, isRude } from '../server/words.ts';

const deck = 'deckdeckdeck', cfg = { title: 'Test', target: 5, talkMin: 45, qaMin: 10, blocked: ['drongo'], links: [{ name: 'Slides', url: 'example.org/a' }] };
const four = { block: 'blockfour000', def: { type: 'four', text: 'Sleepiest?', opts: ['Koala', 'Wombat', 'Echidna', 'Quokka'], hide: true } };
const open = (max, block = 'blockopen000') => ({ block, def: { type: 'open', text: 'One word?', opts: [], max, hide: true } });
let s, c;
before(async () => { s = await startServer(8181); c = creator(s.base); });
after(() => s.stop());
const live = async () => (await c('/api/c/live', { deck, cfg })).body.code;
const student = async (code, name = '') => { const u = client(s.base); const r = await u(`/api/s/${code}/join`, { name }); assert.equal(r.status, 200); return Object.assign(u, { me: r.body }); };

test('a choice question from opening to results', async () => {
  const code = await live(), a = await student(code, 'Ann'), b = await student(code);
  assert.match(b.me.name, /^\w+ \w+/);
  const { id } = (await c('/api/c/show', four)).body;
  const slide = await listen(s.base + '/api/c/stream', { authorization: 'Bearer ' + KEY });
  assert.equal((await a(`/api/s/${code}/answer`, { q: id, v: 1 })).status, 200);
  assert.equal((await a(`/api/s/${code}/answer`, { q: id, v: 0 })).status, 200); // changed their mind
  assert.equal((await b(`/api/s/${code}/answer`, { q: id, v: 0 })).status, 200);
  for (const v of [4, -1, 1.5, '1', null]) assert.equal((await b(`/api/s/${code}/answer`, { q: id, v })).status, 422);
  let v = await slide.until(x => x.q?.answered === 2);
  assert.equal(v.q.results, null, 'results stay hidden until revealed');
  const p = client(s.base), key = v.presenterUrl.split('.').pop();
  assert.equal((await p(`/api/p/${code}/do`, { do: 'reveal' })).status, 401);
  assert.equal((await p('/api/p/login', { code, key: 'nope' })).status, 401);
  assert.equal((await p('/api/p/login', { code, key })).status, 200);
  assert.equal((await p(`/api/p/${code}/do`, { do: 'reveal' })).status, 200);
  v = await slide.until(x => x.q?.results);
  assert.deepEqual(v.q.results.counts, [2, 0, 0, 0]);
  await c('/api/c/hide', { block: four.block });
  assert.equal((await a(`/api/s/${code}/answer`, { q: id, v: 2 })).status, 409, 'closed after leaving the slide');
  slide.close();
});

test('open questions allow one answer unless set up for more', async () => {
  const code = await live(), a = await student(code);
  let { id } = (await c('/api/c/show', open(1))).body;
  assert.equal((await a(`/api/s/${code}/answer`, { q: id, v: 'sleepy' })).status, 200);
  assert.equal((await a(`/api/s/${code}/answer`, { q: id, v: 'fluffy', slot: 1 })).status, 422);
  assert.deepEqual((await a(`/api/s/${code}/answer`, { q: id, v: 'fluffy' })).body.answers[id], ['fluffy']);
  ({ id } = (await c('/api/c/show', open(3, 'blockopen333'))).body);
  assert.equal((await a(`/api/s/${code}/answer`, { q: id, v: 'x', slot: 2 })).status, 422, 'no gaps');
  for (const [slot, v] of ['a1', 'b2', 'c3'].entries()) assert.equal((await a(`/api/s/${code}/answer`, { q: id, v, slot })).status, 200);
  assert.equal((await a(`/api/s/${code}/answer`, { q: id, v: 'd4', slot: 3 })).status, 422);
});

test('questions reach the presenter; only those for the end reach the slide, until done', async () => {
  const code = await live(), a = await student(code, 'Ann');
  await a(`/api/s/${code}/ask`, { text: '<b>Why?</b>', when: 'now' }); await a(`/api/s/${code}/ask`, { text: 'Later', when: 'end' });
  const slide = await listen(s.base + '/api/c/stream', { authorization: 'Bearer ' + KEY }), v = await slide.until(x => x.code === code);
  assert.deepEqual(v.end, [{ id: 2, text: 'Later' }], 'no names, and nothing sent for now');
  const r = await fetch(s.base + '/api/p/login', { method: 'POST', headers: { origin: s.base, 'content-type': 'application/json' }, body: JSON.stringify({ code, key: v.presenterUrl.split('.').pop() }) });
  const phone = await listen(`${s.base}/api/p/${code}/stream`, { cookie: r.headers.getSetCookie()[0].split(';')[0] });
  const { asks } = await phone.until(x => x.asks?.length === 2); phone.close();
  assert.deepEqual(asks.map(x => [x.text, x.when, x.name]), [['<b>Why?</b>', 'now', 'Ann'], ['Later', 'end', 'Ann']]);
  await a(`/api/s/${code}/ask`, { text: 'Is that drongo coming?', when: 'end' }); await a(`/api/s/${code}/ask`, { text: 'Last one', when: 'end' });
  assert.deepEqual((await slide.until(x => x.end.length > 1)).end.map(x => x.text), ['Later', 'Last one'], 'filtered questions stay off the slide');
  const p = client(s.base); await p('/api/p/login', { code, key: v.presenterUrl.split('.').pop() });
  await p(`/api/p/${code}/do`, { do: 'done', id: 2, on: true }); assert.deepEqual((await slide.until(x => x.end.length === 1)).end[0].text, 'Last one');
  const x = await listen(`${s.base}/api/s/${code}/stream`, {}); assert.equal(x.status, 401); x.close(); slide.close();
});

test('ad hoc questions: written on the phone, opened by the slide', async () => {
  const code = await live(), a = await student(code), slide = await listen(s.base + '/api/c/stream', { authorization: 'Bearer ' + KEY });
  const key = (await slide.until(x => x.code === code)).presenterUrl.split('.').pop(), p = client(s.base), act = b => p(`/api/p/${code}/do`, b), show = on => c('/api/c/' + (on ? 'show' : 'hide'), { adhoc: true });
  await p('/api/p/login', { code, key });
  const def = text => ({ type: 'two', text, opts: ['Yes', 'No'] });
  assert.equal((await a(`/api/p/${code}/do`, { do: 'add', def: def('x') })).status, 401, 'students cannot add questions');
  assert.equal((await act({ do: 'add', def: { type: 'two', text: 'Half', opts: ['Yes'] } })).status, 400);
  await act({ do: 'add', def: def('One?'), use: true }); await act({ do: 'add', def: def('Two?') });
  let v = await slide.until(x => x.adhoc?.text === 'One?');
  assert.equal(v.q, null, 'waits for the slide');
  await show(true); v = await slide.until(x => x.q?.open && x.q.text === 'One?');
  assert.equal((await a(`/api/s/${code}/answer`, { q: v.q.id, v: 0 })).status, 200);
  await act({ do: 'add', def: def('Three?'), use: true }); // straight on screen
  v = await slide.until(x => x.q?.open && x.q.text === 'Three?');
  await act({ do: 'drop', q: v.q.id }); v = await slide.until(x => !x.adhoc);
  assert.equal((await a(`/api/s/${code}/answer`, { q: v.q?.id ?? 'x', v: 0 })).status, 409);
  await c('/api/c/show', four); await show(false); // the next slide can report before the old one leaves
  v = await slide.until(x => x.q?.open && x.q.block === four.block); slide.close();
  const report = (await client(s.base)((await c('/api/c/export', { code, kind: 'report' })).body.path)).body;
  assert.ok(report.includes('One?') && report.includes('A: Yes'));
});

test('rank, stars and pulse', async () => {
  const code = await live(), people = []; for (let i = 0; i < 3; i++) people.push(await student(code));
  const all = async (block, def, votes, bad) => {
    const { status, body: { id } } = await c('/api/c/show', { block, def: { hide: false, ...def } }); assert.equal(status, 200);
    for (const v of bad) assert.equal((await people[0](`/api/s/${code}/answer`, { q: id, v })).status, 422, JSON.stringify(v));
    for (const [i, v] of votes.entries()) assert.equal((await people[i](`/api/s/${code}/answer`, { q: id, v })).status, 200);
    const l = await listen(s.base + '/api/c/stream', { authorization: 'Bearer ' + KEY }), v = await l.until(x => x.q?.id === id && x.q.answered === votes.length); l.close(); return v.q;
  };
  const r = await all('blockrank000', { type: 'rank', text: 'Order?', opts: ['Cost', 'Speed', 'Safety'] }, [[2, 0, 1], [2, 1, 0], [0, 2, 1]], [[0, 1], [0, 0, 1], [0, 1, 3], 1, '012', null, [0, 1, 2, 2]]);
  assert.deepEqual(r.results.places.map(([i, a]) => [i, +a.toFixed(2)]), [[2, 1.33], [0, 2], [1, 2.67]]);
  const st = await all('blockstars00', { type: 'stars', text: 'Good?', opts: ['a', 'b', 'c', 'd', 'e'] }, [4, 4, 2], [5, -1, [1]]);
  assert.deepEqual(st.results.counts, [0, 0, 1, 0, 2]);
  const pu = await all('blockpulse00', { type: 'pulse', text: 'We understand', goal: 70 }, [0, 0, 1], [2]);
  assert.deepEqual([pu.results.counts, pu.goal], [[2, 1], 70]);
  await c('/api/c/question', { block: 'blockpulse00', def: { type: 'pulse', text: 'We understand', goal: 60 } });
  const l = await listen(s.base + '/api/c/stream', { authorization: 'Bearer ' + KEY }); assert.equal((await l.until(x => x.q?.goal === 60)).q.answered, 3, 'a new target keeps the answers'); l.close();
  for (const n of [1, 9]) { const x = await c('/api/c/question', { block: 'blockrank001', def: { type: 'rank', text: 'x', opts: Array.from({ length: n }, (_, i) => 'i' + i) } }); assert.equal(x.status, n === 1 ? 400 : 200); }
  assert.equal((await c('/api/c/question', { block: 'blockbad0000', def: { type: 'constructor', text: 'x', opts: [] } })).status, 400);
  const get = async kind => (await client(s.base)((await c('/api/c/export', { code, kind })).body.path)).body, data = await get('data'), report = await get('report');
  for (const t of ['1. Safety; 2. Cost; 3. Speed', '5 of 5: e', 'Thumbs down']) assert.ok(data.includes(t), t);
  assert.ok(report.includes('Average 4.3 out of 5') && report.includes('Target: 60%') && report.includes('<td>1.3</td>'));
});

