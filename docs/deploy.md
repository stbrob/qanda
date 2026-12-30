# Deploy

You run one small container. It needs:

- **HTTPS on a real domain name.** PowerPoint refuses anything else.
- **Exactly one copy.** Live sessions are held in memory, so two copies behind a load balancer will not work.
- **A disk that survives restarts**, mounted at `/data`.
- About 512 MB of free memory.

Pick one:

- [A. Your own or a cloud server, with HTTPS included](#a-a-server-with-https-included) (simplest)
- [B. Behind a reverse proxy you already have](#b-behind-an-existing-reverse-proxy)
- [C. A container platform](#c-a-container-platform)

## A. A server with HTTPS included

This works the same on a machine in your office and on a virtual machine from any cloud provider, such as AWS EC2, Azure,
Google Compute Engine, DigitalOcean or Hetzner. The smallest size with 1 GB of memory or more is enough.

1. **Get a server** running Linux, with [Docker Engine and Compose](https://docs.docker.com/engine/install/) installed.
2. **Open ports 80 and 443** (TCP, and optionally UDP 443) in its firewall. In a cloud, this is usually a "security group"
   or "network rule". At home or in an office, forward both ports from the router.
3. **Point a domain at it.** Add a DNS `A` record, such as `qanda.example.com`, with the server's public IP address.
4. **Download and set up:**
   ```sh
   git clone https://github.com/stbrob/qanda.git
   cd qanda
   cp .env.example .env
   chmod 600 .env
   openssl rand -hex 24
   ```
   Edit `.env`. Set `DOMAIN=qanda.example.com` and `CREATOR_KEYS=yourname:` followed by the key you just made. For more
   presenters, add more pairs with commas between them.
5. **Start it:**
   ```sh
   docker compose up -d --build
   ```
6. **[Check it](#check-it).** The first visit can take a minute while Caddy gets the certificate.

A server that the internet cannot reach cannot get a certificate this way. Use option B with your own certificate.

## B. Behind an existing reverse proxy

Set up `.env` as in step 4 above, then:

```sh
docker compose -f compose.proxy.yml up -d --build
```

The app listens on `127.0.0.1:8080`, or the port in `HOST_PORT`. Your proxy must:

- provide HTTPS for `DOMAIN`
- **not buffer responses**, and allow them to stay open for an hour, because live updates use one long response per phone
- **append** the visitor's address to `X-Forwarded-For`
- not cache
- allow two connections per phone (nginx's default of 1,024 per worker is too low for a large room)

For nginx:

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name qanda.example.com;
    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;
    access_log off;  # a log would keep IP addresses after their session is deleted

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Real-Port $remote_port;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
```

Nginx Proxy Manager: create a proxy host, turn caching off, and put everything from `access_log off;` onwards, apart from
the `proxy_pass` line, in the Advanced tab.

**If your proxy runs in Docker too,** put both on one Docker network and proxy to `app:8080` instead of publishing a port.

**If there is more than one proxy in front,** such as Cloudflare and then nginx, see `CLIENT_IP_HEADER` in
[configuration](configuration.md#visitors-addresses).

## C. A container platform

Any platform that runs a Docker image can work if it meets the needs at the top of this page. None has been tested yet.
Use the ready-made image,
`ghcr.io/stbrob/qanda:1` (Intel/AMD and ARM), or build your own from the `Dockerfile`. Then set:

| Setting | Value |
| --- | --- |
| Container port | `8080` |
| Health check | `GET /health` |
| Instances | Exactly 1, always on. Turn off autoscaling and scale to zero |
| Persistent disk | Mounted at `/data`, writable by user ID 1000. If the platform mounts it for root only, run the container as root |
| Request timeout | As long as allowed. Phones reconnect by themselves when a connection is cut |
| `PUBLIC_URL` | `https://` and your domain |
| `CREATOR_KEYS` | As a secret |
| `TRUSTED_PROXIES`, `CLIENT_IP_HEADER` | The platform's proxy addresses and header, see [configuration](configuration.md#visitors-addresses) |

Platforms without a persistent disk lose live sessions at every restart.

## Check it

From any computer with the project downloaded:

```sh
scripts/smoke.sh https://qanda.example.com YOUR_CREATOR_KEY
```

It checks the site, goes live with a session called "Smoke test", joins it, and prints the address the server recorded.
**That address must be the public address of the computer you ran it on,** not one belonging to your proxy. If it is
wrong, the incident log is of no use and everyone shares one rate limit: see
[visitors' addresses](configuration.md#visitors-addresses).

Next: [add it to PowerPoint](powerpoint.md).

## Looking after it

**Update.** Session data is kept.
```sh
git pull
docker compose up -d --build
```
Avoid doing this during a talk. If it happens, phones reconnect and saved answers are safe.

**Add or remove a presenter.** Change `CREATOR_KEYS` in `.env`, then run `docker compose up -d`. Removing or renaming a
presenter cuts them off from their sessions, which are still deleted on time.

**Logs.** `docker compose logs app`

**Backups.** Leave the `data` volume out of them, including snapshots of the whole server if you can. A backup keeps
people's answers after the app has deleted them. There is nothing you need to restore: questions are saved inside the
PowerPoint files.

**Remove everything.** `docker compose down -v` deletes the containers and all session data.

## Problems

| What you see | Likely cause |
| --- | --- |
| Container restarts, log says `Set CREATOR_KEYS` or `must be 24 characters` | `CREATOR_KEYS` is missing or a key is too short |
| No certificate | DNS does not point here yet, or port 80 is blocked. See `docker compose logs caddy` |
| "Wrong origin." when joining | `PUBLIC_URL` (or `DOMAIN`) is not the address in the browser |
| Phones only update after a reload | The proxy is buffering |
| Many people get "Too many tries" | The proxy's address is being recorded for everyone |
| "Answers cannot be saved right now." | The disk is full or `/data` is not writable. Fix it, then restart the app |
