# qanda

**An open source question and answer plug-in for PowerPoint.** Put a question on a slide, people answer on their
phones, and the results appear live on the slide. You host it yourself, so the answers stay with you.

> **Vibe coded.** This project was built by Robert Estherby with [Claude](https://claude.com/claude-code), Anthropic's
> AI model, which wrote the code and these documents. It has automated tests, but it has not had an independent security
> audit. Read [SECURITY.md](SECURITY.md) before using it for anything sensitive.

![A question slide with live results, next to the same question on a phone](docs/images/overview.png)

## What it does

- **Six question types:** open text with a word cloud, 2 choices, 4 choices, ranking, 5 stars, and a thumbs up/down pulse.
- **Works by itself:** a question opens when you reach its slide, counts down, then shows its results.
- **Nothing to install for the audience:** scan a QR code, get a name such as "Teal Quokka", and answer. No accounts.
- **Presenter's phone:** timers, results, audience questions, and questions made up on the spot.
- **Audience questions:** sent for now or for the end, with an optional slide that lists the ones for the end.
- **Links:** up to five, opened on every phone when you reach a slide.
- **Reports:** a readable report, a spreadsheet of every answer, and an incident log.
- **Private by default:** each session is deleted after 72 hours. No analytics, cookies only for joining, no database.

The [user guide](docs/user-guide.md) covers every feature.

## Get started

You need a computer or cloud server with Docker, and a domain name pointing at it. PowerPoint only accepts HTTPS, and the
setup below gets the certificate for you.

```sh
git clone https://github.com/stbrob/qanda.git
cd qanda
cp .env.example .env
openssl rand -hex 24        # makes a creator key
nano .env                   # set DOMAIN, and CREATOR_KEYS as yourname:the-key
docker compose up -d --build
```

Then open `https://your-domain/manifest.xml` to download the plug-in, and [add it to PowerPoint](docs/powerpoint.md).

| Guide | For |
| --- | --- |
| [Deploy](docs/deploy.md) | Your own server, a cloud server, or behind an existing reverse proxy |
| [Add to PowerPoint](docs/powerpoint.md) | One computer, or everyone in your organisation |
| [User guide](docs/user-guide.md) | Presenters: every feature, step by step |
| [Configuration](docs/configuration.md) | Every setting |
| [Privacy](docs/privacy.md) | What is recorded, for how long, and what you are responsible for |
| [Development](docs/development.md) | Running it on your own computer, tests, releases |
| [Architecture](docs/architecture.md) | How it works, and why |

## What has been tested

| | |
| --- | --- |
| PowerPoint for Mac | Used in real slide shows (version 16.118) |
| PowerPoint for Windows and on the web | **Not tested yet.** They support this kind of plug-in, so it should work. Reports are welcome |
| PowerPoint on iPad and phones | Not supported as the presenting device |
| Audience phones | Any current browser |
| Size | Planned for about 500 people. A load test script simulates 2,000 |

## Licence

[MIT](LICENSE). Use it, change it, share it or sell it. The one condition is attribution: keep the copyright and licence
notice in copies. A visible credit, such as "Based on qanda by Robert Estherby, vibe coded with Claude", is appreciated but
not required. [THIRD_PARTY.md](THIRD_PARTY.md) lists the two bundled components.
