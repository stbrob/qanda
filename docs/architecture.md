# Architecture

## Parts

- **PowerPoint content add-in** (`public/plugin.*`): one web page that shows settings in edit view, and the question or results in a slide show.
- **Audience and presenter pages** (`public/student.*`, `public/presenter.*`): plain HTML, CSS and JavaScript, with no build step.
- **Server** (`server/`): one Node.js process written in TypeScript, which Node runs directly. No npm dependencies.

| File | Does |
| --- | --- |
| `server/main.ts` | Web server, access checks, actions, live updates |
| `server/store.ts` | Session files, and state rebuilt from them |
| `server/words.ts` | Random names, word filter, word cloud terms |
| `server/report.ts` | The three exports |
| `server/manifest.ts` | The PowerPoint manifest |

## Storage

There is no database. Each session is one file of JSON events that is only ever added to. The current state is held in memory and rebuilt from
the file after a restart. An answer is confirmed to the phone only once it is on disk, and answers that arrive together share one disk write.

Each record is sealed with a hash that includes the one before it, so a changed or missing record shows up in the incident log. This catches edits,
but not someone with access to the server who rewrites the whole file.

Because state is in memory, **only one copy of the server can run**.

## Live updates

Phones and slides listen with server-sent events, which are plain HTTP and need no special proxy support beyond turning off buffering. Slides and presenters get at
most four updates a second. Reconnections are spread out at random.

## Who can do what

| Who | Proves it with | Can |
| --- | --- | --- |
| Creator (PowerPoint) | Creator key, sent as a bearer token | Run and export their own sessions |
| Presenter phone | A key derived from the session, in the private QR code, then kept in a cookie | Control one session |
| Audience | A random device cookie, made on joining | Answer and ask in one session |

The server keeps only hashes of creator keys in memory. Export links work once, for one minute. Everything on screen is built from text nodes, and every page has a strict
content security policy. The plug-in page's policy also allows Microsoft's hosts, which PowerPoint needs.

Rate limits work mainly per person, because a campus or office can put hundreds of people behind one IP address.

## Things learned about PowerPoint

- Each block is told when its slide comes and goes, which is how questions open by themselves. PowerPoint flickers between slides, so the block waits 0.3 seconds
  before telling the server.
- Clicking a block gives it the keyboard. Blocks pass slide keys back to PowerPoint, and slides have no buttons.
- PowerPoint can leave the first slide unpainted as a show starts, so blocks draw again shortly after.
- Microsoft does not document whether a block's background can be transparent. That is why the icon blocks have a colour setting.

## Timing

The server keeps the time and sends milliseconds left, so wrong clocks on phones do not matter. Questions close 0.7 seconds after the countdown ends, to let
last-moment answers arrive.
