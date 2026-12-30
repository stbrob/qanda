# Development

You need [Node.js](https://nodejs.org) 24 or later. There is nothing to install with npm.

## Run it on your own computer

1. `scripts/dev-cert.sh` makes a certificate for `https://localhost:3443` that lasts 90 days. On a Mac it is trusted for you, and macOS asks for your password. Elsewhere, add
   `certs/cert.pem` to the trusted root certificates yourself. `scripts/dev-cert.sh --remove` undoes it.
2. `scripts/install-mac.sh` adds "Q&A (this computer)" to PowerPoint on a Mac. Elsewhere, run `node scripts/manifest.mjs https://localhost:3443 > qanda-local.xml` and
   [add that file](powerpoint.md).
3. `npm run dev` starts the server and prints your creator key. Phones on the same Wi-Fi can join.

You can work on the plug-in without PowerPoint too. Open `https://localhost:3443/plugin.html` in a browser, and add `#read` to see the slide show view.

If the wrong network address is printed for phones, set `LAN_IP`.

## Tests

- `npm test` runs everything. Each file in `test/` starts its own server on its own ports, so they run side by side.
- `ulimit -n 12000; npm run load` simulates 2,000 phones. Add a number for a different size: `npm run load -- 500`.
- `scripts/smoke.sh` checks a running server from outside.

GitHub Actions runs the tests, then builds the image and runs the smoke test through Caddy.

## Releases

1. Update the version in `package.json` and add to `CHANGELOG.md`.
2. Push a tag such as `v1.0.0`. GitHub Actions publishes `ghcr.io/OWNER/REPO` for Intel/AMD and ARM.

## Changing the names and look

- Random names and the word filter: `server/words.ts`
- Colours, fonts and layout: `public/app.css` for phones, `public/plugin.css` for slides
- Text is in the page scripts, in English only for now

See [architecture](architecture.md) for how it fits together.
