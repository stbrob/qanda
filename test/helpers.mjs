import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export const KEY = 'test-key-that-is-long-enough';
export const newDir = () => mkdtempSync(join(tmpdir(), 'qanda-'));
export async function startServer(port, dir = newDir(), env = {}) {
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, PORT: port, HOST: '127.0.0.1', PUBLIC_URL: base, CREATOR_KEYS: `me:${KEY},other:another-key-that-is-long-enough`, DATA_DIR: dir, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, no) => { child.stdout.once('data', ok); child.once('exit', () => no(new Error('server stopped'))); });
  const stop = sig => new Promise(ok => { child.once('exit', ok); child.kill(sig); });
  return { base, dir, stop, child };
}
export function client(base, headers = {}) {
  let cookie = '';
  return async (path, data, extra = {}) => {
    const res = await fetch(base + path, { method: data === undefined ? 'GET' : 'POST', headers: { origin: base, ...(data === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers, ...extra }, body: data === undefined ? undefined : JSON.stringify(data) });
    for (const c of res.headers.getSetCookie()) cookie = [...cookie.split('; ').filter(x => x && !x.startsWith(c.split('=')[0] + '=')), c.split(';')[0]].join('; ');
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, body, headers: res.headers };
  };
}
export const creator = (base, key = KEY) => client(base, { authorization: 'Bearer ' + key });
/** Opens a stream and hands back the latest message when it passes a check. */
export async function listen(url, headers) {
  const ctl = new AbortController(), res = await fetch(url, { headers, signal: ctl.signal });
  let last, wake = () => {};
  (async () => { let buf = ''; try { for await (const c of res.body.pipeThrough(new TextDecoderStream())) { buf += c; for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) { const l = buf.slice(0, i).split('\n').find(x => x.startsWith('data: ')); if (l) { last = JSON.parse(l.slice(6)); wake(); } } } } catch {} })();
  return { status: res.status, close: () => ctl.abort(), until: async f => { const end = Date.now() + 3000; while (!(last && f(last))) { if (Date.now() > end) throw new Error('never arrived: ' + JSON.stringify(last)); await Promise.race([new Promise(r => { wake = r; }), new Promise(r => setTimeout(r, 100))]); } return last; } };
}
