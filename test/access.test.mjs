import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, existsSync, appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { KEY, client, creator, listen, newDir, startServer } from './helpers.mjs';
import { manifest } from '../server/manifest.ts';
import { cloudTerms, isRude } from '../server/words.ts';

const deck = 'deckdeckdeck', cfg = { title: 'Test', target: 5, talkMin: 45, qaMin: 10, blocked: ['drongo'], links: [{ name: 'Slides', url: 'example.org/a' }] };
const four = { block: 'blockfour000', def: { type: 'four', text: 'Sleepiest?', opts: ['Koala', 'Wombat', 'Echidna', 'Quokka'], hide: true } };
const open = (max, block = 'blockopen000') => ({ block, def: { type: 'open', text: 'One word?', opts: [], max, hide: true } });
let s, c;
before(async () => { s = await startServer(8184); c = creator(s.base); });
after(() => s.stop());
const live = async () => (await c('/api/c/live', { deck, cfg })).body.code;
const student = async (code, name = '') => { const u = client(s.base); const r = await u(`/api/s/${code}/join`, { name }); assert.equal(r.status, 200); return Object.assign(u, { me: r.body }); };

test('access rules', async () => {
  const code = await live(), stranger = client(s.base);
  assert.equal((await stranger(`/api/s/${code}/answer`, { q: 'x', v: 0 })).status, 401);
  assert.equal((await stranger('/api/c/sessions')).status, 401);
  assert.equal((await stranger('/api/s/zzzzzz')).status, 404);
  const other = creator(s.base, 'another-key-that-is-long-enough');
  assert.deepEqual((await other('/api/c/sessions')).body, []);
  assert.equal((await other('/api/c/export', { code, kind: 'incident' })).status, 404);
  assert.equal((await stranger(`/api/s/${code}/join`, {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await stranger(`/api/s/${code}/join`, {}, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await stranger(`/api/s/${code}/join`, { name: 'x'.repeat(20000) })).status, 413);
  for (const p of ['/server/main.ts', '/../server/main.ts', '/%2e%2e/package.json', '/data/secret']) assert.equal((await stranger(p)).status, 404);
  const page = await stranger('/' + code);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'; /);
  assert.equal((await c('/api/c/live', { deck, cfg: { ...cfg, links: [{ name: 'x', url: 'javascript:alert(1)' }] } })).status, 400);
});

test('live settings: key from a file, secure cookies and headers', async () => {
  const dir = newDir(), f = join(dir, 'k'); writeFileSync(f, KEY + '\n');
  const t = await startServer(8194, dir, { PUBLIC_URL: 'https://qanda.example', CREATOR_KEYS: '', CREATOR_KEYS_FILE: f }), origin = { origin: 'https://qanda.example' };
  const r = await creator(t.base)('/api/c/live', { deck, cfg }, origin); assert.equal(r.status, 200);
  assert.match(r.headers.get('strict-transport-security'), /max-age/);
  const j = await client(t.base)(`/api/s/${r.body.code}/join`, {}, origin);
  assert.match(j.headers.getSetCookie()[0], /^__Host-qd=[\w-]{22}; Path=\/; Max-Age=259200; HttpOnly; SameSite=Lax; Secure$/);
  await t.stop();
});

test('names: rude ones refused, repeats numbered', async () => {
  const code = await live(), u = client(s.base);
  assert.equal((await u(`/api/s/${code}/join`, { name: 'Drongo' })).status, 422);
  assert.equal((await student(code, 'Sam')).me.name, 'Sam');
  assert.equal((await student(code, 'sam')).me.name, 'sam 2');
});

test('word handling', () => {
  for (const w of ['fuck', 'F.U.C.K', 'sh1t', 'fuuuck', 'you c u n t', 'drongos no, drongo yes']) assert.ok(isRude(w, ['drongo']), w);
  for (const w of ['class', 'Scunthorpe', 'assess', 'cocktail', 'grape', 'peacock', 'koala']) assert.ok(!isRude(w), w);
  assert.deepEqual(cloudTerms(' Very  Sleepy! '), ['very sleepy']);
  assert.deepEqual(cloudTerms('They are sleepy because they eat eucalyptus'), ['sleepy', 'because', 'eat', 'eucalyptus']);
});

test('client address: a made-up header is ignored unless it comes from the proxy', async () => {
  for (const [trusted, want] of [['', '127.0.0.1'], ['127.0.0.0/8', '203.0.113.9']]) {
    const t = await startServer(8192, newDir(), { TRUSTED_PROXIES: trusted }), k = creator(t.base), code = (await k('/api/c/live', { deck, cfg })).body.code;
    await client(t.base)(`/api/s/${code}/join`, {}, { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' });
    await t.stop();
    assert.match(readFileSync(join(t.dir, code + '.jsonl'), 'utf8'), new RegExp(`"ip":"${want.replaceAll('.', '\\.')}"`));
  }
});


test('settings: retention, client address header and the PowerPoint manifest', async () => {
  const t = await startServer(8197, newDir(), { PUBLIC_URL: 'https://qanda.example', RETENTION_HOURS: '24', TRUSTED_PROXIES: '127.0.0.0/8', CLIENT_IP_HEADER: 'CF-Connecting-IP', ADDIN_NAME: 'Q&A <Uni>' }), origin = { origin: 'https://qanda.example' };
  const k = creator(t.base), { body: { code } } = await k('/api/c/live', { deck, cfg }, origin), u = client(t.base);
  assert.equal((await u(`/api/s/${code}`)).body.hours, 24);
  const j = await u(`/api/s/${code}/join`, {}, { ...origin, 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '6.6.6.6' });
  assert.match(j.headers.getSetCookie()[0], /Max-Age=86400;/);
  assert.match(readFileSync(join(t.dir, code + '.jsonl'), 'utf8'), /"ip":"203\.0\.113\.7"/);
  const [one] = (await k('/api/c/sessions')).body; assert.equal(one.expires - one.started, 24 * 3600_000);
  const m = await u('/manifest.xml'); assert.equal(m.status, 200);
  assert.ok(m.body.includes('https://qanda.example/plugin.html') && m.body.includes('Q&#38;A &#60;Uni&#62;'));
  await t.stop();
  assert.equal((await client(s.base)('/manifest.xml')).status, 404, 'no manifest without https');
});

test('manifest IDs: steady for one address, different between servers', () => {
  const id = a => /<Id>(.*)<\/Id>/.exec(manifest(a))[1];
  assert.match(id('https://a.example'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(id('https://a.example'), id('https://a.example/x')); assert.notEqual(id('https://a.example'), id('https://b.example'));
  assert.throws(() => manifest('http://a.example')); assert.throws(() => manifest('https://a.example', 'nope'));
});
