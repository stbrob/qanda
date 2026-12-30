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
before(async () => { s = await startServer(8182); c = creator(s.base); });
after(() => s.stop());
const live = async () => (await c('/api/c/live', { deck, cfg })).body.code;
const student = async (code, name = '') => { const u = client(s.base); const r = await u(`/api/s/${code}/join`, { name }); assert.equal(r.status, 200); return Object.assign(u, { me: r.body }); };

test('timer: closes the question, shows the results, and does not restart by itself', async () => {
  const code = await live(), a = await student(code), q = { block: 'blocktimer00', def: { type: 'two', text: 'Quick?', opts: ['Yes', 'No'], hide: true, secs: 1 } };
  const slide = await listen(s.base + '/api/c/stream', { authorization: 'Bearer ' + KEY }), phone = client(s.base), show = (x = q) => c('/api/c/show', x);
  await phone('/api/p/login', { code, key: (await slide.until(x => x.code === code)).presenterUrl.split('.').pop() });
  await show(); await slide.until(x => x.q?.open); let v = await slide.until(x => x.q && !x.q.open);
  await show(); v = await slide.until(x => x.q?.open); // nobody answered, so it starts afresh
  assert.equal(v.q.results, null); assert.ok(v.q.left > 0 && v.q.left <= 1000);
  assert.equal((await a(`/api/s/${code}/answer`, { q: v.q.id, v: 1 })).status, 200);
  v = await slide.until(x => x.q && !x.q.open); assert.deepEqual([v.q.results.counts, v.q.left], [[0, 1], null]);
  assert.equal((await a(`/api/s/${code}/answer`, { q: v.q.id, v: 0 })).status, 409);
  await show({ ...four, def: { ...four.def, secs: 0 } }); v = await slide.until(x => x.q?.block === four.block); assert.deepEqual([v.q.open, v.q.left], [true, null], 'no limit');
  await show(); v = await slide.until(x => x.q?.block === q.block); assert.ok(!v.q.open && v.q.results, 'coming back shows the results');
  await phone(`/api/p/${code}/do`, { do: 'open', q: v.q.id }); v = await slide.until(x => x.q?.open); assert.equal(v.q.results, null, 'opened again by hand, with a new countdown');
  await show(four); v = await slide.until(x => x.q?.block === four.block && x.q.secs === 15); // the default
  slide.close();
});

test('timer: carries on after a restart', async () => {
  const dir = newDir(); let t = await startServer(8193, dir); let k = creator(t.base);
  const { body: { code } } = await k('/api/c/live', { deck, cfg }), u = client(t.base); await u(`/api/s/${code}/join`, {});
  const { body: { id } } = await k('/api/c/show', { block: 'blocktimer00', def: { type: 'two', text: 'Quick?', opts: ['Yes', 'No'], secs: 1 } });
  await u(`/api/s/${code}/answer`, { q: id, v: 0 }); await t.stop('SIGKILL'); t = await startServer(8193, dir);
  const slide = await listen(t.base + '/api/c/stream', { authorization: 'Bearer ' + KEY }), v = await slide.until(x => x.q && !x.q.open); slide.close(); await t.stop();
  assert.deepEqual(v.q.results.counts, [1, 0]);
});

