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
before(async () => { s = await startServer(8183); c = creator(s.base); });
after(() => s.stop());
const live = async () => (await c('/api/c/live', { deck, cfg })).body.code;
const student = async (code, name = '') => { const u = client(s.base); const r = await u(`/api/s/${code}/join`, { name }); assert.equal(r.status, 200); return Object.assign(u, { me: r.body }); };

test('clearing a session: deletes what students sent, keeps the setup', async ctx => {
  const dir = newDir(); let t = await startServer(8195, dir), k = creator(t.base);
  ctx.after(() => t.child.kill('SIGKILL'));
  const { body: { code } } = await k('/api/c/live', { deck, cfg }), auth = { authorization: 'Bearer ' + KEY }, path = join(dir, code + '.jsonl');
  const slide = await listen(t.base + '/api/c/stream', auth), first = await slide.until(x => x.code === code), key = first.presenterUrl.split('.').pop(), p = client(t.base), u = client(t.base);
  await p('/api/p/login', { code, key }); await u(`/api/s/${code}/join`, { name: 'Testy McTest' });
  await p(`/api/p/${code}/do`, { do: 'add', use: true, def: { type: 'two', text: 'Kept?', opts: ['Yes', 'No'] } });
  const { id } = (await k('/api/c/show', four)).body; await u(`/api/s/${code}/answer`, { q: id, v: 0 }); await u(`/api/s/${code}/ask`, { text: 'Rehearsal question', when: 'end' });
  assert.equal((await creator(t.base, 'another-key-that-is-long-enough')('/api/c/clear', { code })).status, 404, 'only the owner');
  await k('/api/c/hold', { code, on: true }); assert.equal((await k('/api/c/clear', { code })).status, 409, 'kept for investigation'); assert.ok(readFileSync(path, 'utf8').includes('Testy'));
  await k('/api/c/hold', { code, on: false }); await slide.until(x => x.joined === 1 && x.adhoc);
  const both = await Promise.all([k('/api/c/clear', { code }), k('/api/c/clear', { code })]); assert.ok(both.some(x => x.status === 200) && both.every(x => [200, 409].includes(x.status)));
  const check = async v => {
    assert.deepEqual([v.code, v.joined, v.end, v.q, v.adhoc.text, v.presenterUrl], [code, 0, [], null, 'Kept?', first.presenterUrl]); assert.ok(v.expires > first.expires);
    assert.equal((await u(`/api/s/${code}`)).body.joined, false); assert.equal((await u(`/api/s/${code}/answer`, { q: id, v: 0 })).status, 401);
    assert.equal((await p(`/api/p/${code}`)).status, 200, 'the presenter phone stays connected');
  };
  await check(await slide.until(x => x.joined === 0)); slide.close();
  assert.ok(!/Testy|Rehearsal/.test(readFileSync(path, 'utf8'))); assert.deepEqual(readdirSync(dir).sort(), [code + '.jsonl', 'secret'].sort());
  await t.stop('SIGKILL'); t = await startServer(8195, dir); k = creator(t.base);
  const again = await listen(t.base + '/api/c/stream', auth); await check(await again.until(x => x.code)); again.close();
  assert.equal((await u(`/api/s/${code}/join`, { name: 'Real Person' })).body.name, 'Real Person'); const now = (await k('/api/c/show', four)).body; assert.equal((await u(`/api/s/${code}/answer`, { q: now.id, v: 1 })).status, 200);
  const log = (await client(t.base)((await k('/api/c/export', { code, kind: 'incident' })).body.path)).body;
  assert.ok(log.includes('Cleared by the presenter') && log.includes('1 people') && log.includes('every record matches') && log.includes('Real Person')); await t.stop();
});

test('slides that open a page on every phone', async () => {
  const code = await live(), u = client(s.base); let cookie;
  { const r = await fetch(`${s.base}/api/s/${code}/join`, { method: 'POST', headers: { origin: s.base, 'content-type': 'application/json' }, body: '{}' }); cookie = r.headers.getSetCookie()[0].split(';')[0]; }
  const phone = await listen(`${s.base}/api/s/${code}/stream`, { cookie }), at = (block, prompt, on = true) => c('/api/c/' + (on ? 'show' : 'hide'), { block, prompt });
  await c('/api/c/show', four); await phone.until(x => x.q);
  assert.equal((await at('blocklinks00', { what: 'links', link: 1 })).status, 200);
  let v = await phone.until(x => x.prompt); assert.deepEqual([v.prompt.what, v.prompt.link, v.q], ['links', 1, null], 'the page replaces the question');
  const { id } = v.prompt; await at('blocklinks00', { what: 'links', link: 1 }); await at('blockinvite0', { what: 'ask' });
  v = await phone.until(x => x.prompt?.what === 'ask'); assert.notEqual(v.prompt.id, id); assert.ok(!('block' in v.prompt));
  await at('blocklinks00', { what: 'links', link: 1 }, false); // the old slide can report late
  await c('/api/c/config', { deck, cfg }); v = await phone.until(x => x.prompt?.what === 'ask');
  await c('/api/c/show', four); v = await phone.until(x => x.q); assert.equal(v.prompt, null, 'a question closes the page');
  await at('blockinvite0', { what: 'ask' }); await phone.until(x => x.prompt); await at('blockinvite0', { what: 'ask' }, false); await phone.until(x => !x.prompt); phone.close();
  for (const p of [{ what: 'nope' }, null, 5]) assert.equal((await at('blocklinks00', p)).status, 400);
  assert.equal((await u('/api/c/show', { block: 'blocklinks00', prompt: { what: 'links' } })).status, 401);
});

test('answers survive a crash, exports are complete, tampering shows, purge and hold work', async () => {
  const dir = newDir(); let t = await startServer(8196, dir), k = creator(t.base);
  const code = (await k('/api/c/live', { deck, cfg })).body.code, u = client(t.base);
  await u(`/api/s/${code}/join`, { name: '=cmd' });
  const { id } = (await k('/api/c/show', open(1))).body;
  await u(`/api/s/${code}/answer`, { q: id, v: 'first' }); await u(`/api/s/${code}/answer`, { q: id, v: '<script>x' });
  await t.stop('SIGKILL');
  const file = join(dir, code + '.jsonl');
  appendFileSync(file, '{"h":"torn');
  t = await startServer(8196, dir); k = creator(t.base);
  assert.deepEqual((await u(`/api/s/${code}/name`, { name: 'Zed' })).body.answers[id], ['<script>x']);
  const get = async kind => (await client(t.base)((await k('/api/c/export', { code, kind })).body.path)).body;
  const link = (await k('/api/c/export', { code, kind: 'data' })).body.path;
  assert.equal((await client(t.base)(link)).status, 200); assert.equal((await client(t.base)(link)).status, 404, 'links work once');
  const data = await get('data'), incident = await get('incident'), report = await get('report');
  assert.ok(data.includes('"first"') && data.includes('"<script>x"') && data.includes(`"'=cmd"`), 'full history, formula made safe');
  assert.ok(!data.includes('127.0.0.1') && !report.includes('127.0.0.1') && incident.includes('127.0.0.1'), 'addresses only in the incident log');
  assert.ok(incident.includes('every record matches') && !report.includes('<script>x'));
  writeFileSync(file, readFileSync(file, 'utf8').replace('"v":"first"', '"v":"other"'));
  assert.ok((await get('incident')).includes('FAILED'));
  await t.stop();
  // Rewrite the start time to 73 hours ago, with seals to match, then restart: first held, then released.
  const age = hold => { let h = ''; const lines = readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l).e); if (lines[0].t > Date.now() - 7e7) lines[0].t -= 73 * 3600_000;
    lines.push({ t: Date.now(), k: 'hold', on: hold }); writeFileSync(file, lines.map(e => { const b = JSON.stringify(e); h = createHash('sha256').update(h + b).digest('hex'); return `{"h":"${h}","e":${b}}\n`; }).join('')); };
  age(true); t = await startServer(8196, dir);
  assert.ok(existsSync(file)); assert.equal((await u(`/api/s/${code}/name`, { name: 'Q' })).status, 410);
  await t.stop(); age(false); t = await startServer(8196, dir); await t.stop();
  assert.deepEqual(readdirSync(dir), ['secret']);
});
