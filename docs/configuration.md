# Configuration

Settings are environment variables. With the included Compose files, put them in `.env`.

## In `.env` only

| Setting | Meaning |
| --- | --- |
| `DOMAIN` | Your address without `https://`. The Compose files turn it into `PUBLIC_URL` |
| `HOST_PORT` | `compose.proxy.yml` only: the local port to listen on. Default `8080` |

## The app

| Setting | Default | Meaning |
| --- | --- | --- |
| `PUBLIC_URL` | `http://localhost:8080` | The address people use. Must be `https://` for PowerPoint. With `https://`, cookies are marked secure |
| `CREATOR_KEYS` | none, required | One key per presenter, as `name:key,name:key`. Keys need 24 characters or more. Each presenter sees only their own sessions |
| `CREATOR_KEYS_FILE` | | A file holding the same thing, with commas or one per line. For Docker secrets. Used instead of `CREATOR_KEYS` |
| `RETENTION_HOURS` | `72` | Hours from going live until a session is deleted, from 1 to 8760. The joining page tells people this number. Changing it affects existing sessions too |
| `MAX_PEOPLE` | `2500` | Most people in one session |
| `TRUSTED_PROXIES` | none | Addresses or ranges allowed to state a visitor's real address, separated by commas |
| `CLIENT_IP_HEADER` | `X-Forwarded-For` | The header a trusted proxy puts that address in |
| `ADDIN_NAME` | `Q&A` | The name in PowerPoint's Add-ins menu |
| `ADDIN_ID` | made from `PUBLIC_URL` | A UUID. Set it only to [keep an old ID](powerpoint.md#changing-the-servers-address) |
| `DATA_DIR` | `./data`, or `/data` in Docker | Where sessions are kept |
| `PORT`, `HOST` | `8080`, `0.0.0.0` | Where the app listens |
| `EXTRA_ORIGINS` | none | Other addresses allowed to use the server, separated by commas. For development |

`TLS_PORT`, `TLS_KEY`, `TLS_CERT` and `DIAG_FILE` are used by `npm run dev` only.

## Visitors' addresses

The app records each visitor's IP address for the incident log, and uses it to limit guessing. Behind a proxy, it sees the
proxy's address unless told otherwise.

- `TRUSTED_PROXIES` says which connections to believe. `compose.yml` trusts private ranges, which is safe because only Caddy
  can reach the app. **If other people can reach the app's port directly, list only your proxy's address.** Otherwise they can
  make up any address they like.
- The app believes the **last** address in the header, because that is the one your own proxy added.
- With two proxies in a row, the last address is the first proxy's. If the outer one sets a header of its own, use it. For
  Cloudflare, set `CLIENT_IP_HEADER=CF-Connecting-IP`, and make sure visitors cannot go around Cloudflare to your server.
- `X-Real-Port`, if the proxy sends it, records the visitor's source port. Some networks share one address between many
  people, and need the port to tell them apart.

Run `scripts/smoke.sh` after any change here, and check the address it prints.
