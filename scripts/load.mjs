// Load test: many phones connect, one question opens, everyone answers. Usage: node scripts/load.mjs [phones]
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { client, creator, startServer } from '../test/helpers.mjs';
const N = Number(process.argv[2] ?? 2000), PORT = 8199, s = await startServer(PORT), c = creator(s.base);
process.on('exit', () => s.child.kill('SIGKILL'));
const pct = (a, p) => Math.round(a.sort((x, y) => x - y)[Math.floor((a.length - 1) * p)]);
const show = (label, a) => console.log(`${label}: median ${pct(a, .5)} ms, 95% ${pct(a, .95)} ms, slowest ${pct(a, 1)} ms`);
const { body: { code } } = await c('/api/c/live', { deck: 'loadloadload', cfg: { title: 'Load' } });
const agent = new http.Agent({ keepAlive: true, maxSockets: 100 });
const call = (path, data, cookie) => new Promise((ok, no) => {
  const b = JSON.stringify(data), t = performance.now();
  const r = http.request({ port: PORT, host: '127.0.0.1', path, method: 'POST', agent, headers: { origin: s.base, 'content-type': 'application/json', 'content-length': Buffer.byteLength(b), ...(cookie ? { cookie } : {}) } }, res => { res.resume(); res.on('end', () => ok({ status: res.statusCode, ms: performance.now() - t, cookie: res.headers['set-cookie']?.[0].split(';')[0] })); });
  r.on('error', no); r.end(b);
});
const joins = await Promise.all(Array.from({ length: N }, () => call(`/api/s/${code}/join`, {})));
console.log(`joined: ${joins.filter(j => j.status === 200).length} of ${N}`); show('join', joins.map(j => j.ms));
let openAt, got = [], connected = 0, wake;
const streams = [];
for (let i = 0; i < N; i += 100) await Promise.all(joins.slice(i, i + 100).map(j => new Promise((ok, no) => {
  const r = http.get({ port: PORT, host: '127.0.0.1', path: `/api/s/${code}/stream`, headers: { cookie: j.cookie }, agent: false }, res => {
    res.setEncoding('utf8'); connected++; ok();
    res.on('data', d => { if (openAt && d.includes('"q":{')) { got.push(performance.now() - openAt); if (got.length === N) wake(); } }); res.on('error', () => {});
  });
  r.on('error', no); streams.push(r);
})));
console.log(`connected at once: ${connected}`);
const all = new Promise(r => { wake = r; });
openAt = performance.now();
const { body: { id } } = await c('/api/c/show', { block: 'loadblock000', def: { type: 'four', text: 'Load?', opts: ['a', 'b', 'c', 'd'] } });
await Promise.race([all, new Promise(r => setTimeout(r, 10_000))]);
console.log(`question reached: ${got.length} of ${N}`); show('question arrives', got);
const t = performance.now(), answers = await Promise.all(joins.map((j, i) => call(`/api/s/${code}/answer`, { q: id, v: i % 4 }, j.cookie)));
console.log(`answers saved to disk: ${answers.filter(a => a.status === 200).length} of ${N} in ${Math.round(performance.now() - t)} ms`); show('answer', answers.map(a => a.ms));
console.log(`server memory: ${Math.round(Number(execFileSync('ps', ['-o', 'rss=', '-p', String(s.child.pid)])) / 1024)} MB`);
streams.forEach(r => r.destroy()); await s.stop('SIGKILL'); process.exit(0);
