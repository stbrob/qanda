// Runs everything on this computer. PowerPoint uses https://localhost:3443; phones on the same Wi-Fi use plain http.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(dirname(fileURLToPath(import.meta.url))), certs = join(root, 'certs'), data = join(root, 'data'), keyFile = join(data, 'dev-key');
if (!existsSync(join(certs, 'cert.pem'))) { console.error('Run scripts/dev-cert.sh first. It makes the certificate PowerPoint needs.'); process.exit(1); }
mkdirSync(data, { recursive: true, mode: 0o700 });
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(24).toString('hex'), { mode: 0o600 });
const key = readFileSync(keyFile, 'utf8').trim(), nets = Object.entries(networkInterfaces()).flatMap(([n, a]) => a.map(x => ({ n, ...x }))).filter(a => a.family === 'IPv4' && !a.internal);
const ip = process.env.LAN_IP ?? (nets.find(a => a.n.startsWith('en')) ?? nets[0])?.address ?? 'localhost', port = process.env.PORT ?? '8080';
console.log(`Creator key: ${key}\nPhones open:  http://${ip}:${port} (same Wi-Fi)\nCtrl+C stops it.\n`);
const child = spawn(process.execPath, ['server/main.ts'], { cwd: root, stdio: 'inherit', env: { ...process.env, PORT: port, PUBLIC_URL: `http://${ip}:${port}`, EXTRA_ORIGINS: 'https://localhost:3443', CREATOR_KEYS: `dev:${key}`, DATA_DIR: data, DIAG_FILE: join(data, 'plugin.log'), TLS_PORT: '3443', TLS_KEY: join(certs, 'key.pem'), TLS_CERT: join(certs, 'cert.pem') } });
child.on('exit', c => process.exit(c ?? 0));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
