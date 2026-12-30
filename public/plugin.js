/* global Office, qrcode */
import { $, api, average, face, h, hours, koala, pulse, seconds, star } from '/common.js';
import { questionForm } from '/qform.js';
const app = $('app'), id = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join('');
const EMPTY = { title: '', target: 0, talkMin: 45, qaMin: 10, blocked: [], links: [] };
let block, reading = false, preview = false, snap = null, error = '', settings, key = '';
try { key = localStorage.getItem('qanda-key') ?? ''; } catch {}
const call = (path, data) => api('/api/c/' + path, data, { authorization: 'Bearer ' + key });

// ---- saving: settings live inside the PowerPoint file ----
const save = () => new Promise((ok, no) => { settings.set('block', block); settings.saveAsync(r => r.status === 'succeeded' ? ok() : no(new Error('PowerPoint could not save this block.'))); });
const inPowerPoint = host => host === Office.HostType.PowerPoint;
const pageSettings = { // lets the page run in a normal browser for testing
  get: () => { try { return JSON.parse(sessionStorage.getItem('block')); } catch { return null; } }, set: (_, v) => sessionStorage.setItem('block', JSON.stringify(v)), saveAsync: f => f({ status: 'succeeded' }),
};

// ---- live connection, only while this block is on screen ----
let link = null;
async function connect() {
  if (link || !key || document.visibilityState !== 'visible') return;
  const ctl = link = new AbortController();
  try {
    const res = await fetch('/api/c/stream', { headers: { authorization: 'Bearer ' + key }, signal: ctl.signal });
    if (res.status === 401) { key = ''; error = 'That creator key was not recognised.'; draw(); return; }
    if (!res.ok) throw new Error();
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (let buf = ''; ;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
        const line = buf.slice(0, i).split('\n').find(l => l.startsWith('data: '));
        if (line) { const was = snap?.code + ':' + snap?.expires; snap = JSON.parse(line.slice(6)); snap.at = Date.now(); if (snap.code + ':' + snap.expires !== was) { register(); if (reading) showing(); } update(); }
      }
    }
  } catch {} finally {
    if (link === ctl) link = null;
    if (!ctl.signal.aborted && key) setTimeout(connect, 2000);
  }
}
function disconnect() { link?.abort(); link = null; }

// ---- telling the server which question is on screen ----
const adhoc = () => block?.kind === 'adhoc';
const prompt = () => block?.kind === 'links' ? { what: 'links', link: block.link ?? 0 } : block?.kind === 'invite' ? { what: 'ask', link: 0 } : null; // slides that open a page on every phone
// Shrunk into a corner, there is no room for settings, so those blocks show their icon while editing too.
const tiny = () => !!prompt() && (innerWidth < 320 || innerHeight < 200);
const onShow = () => reading || preview || tiny();
const ready = () => key && (adhoc() || prompt() || block?.kind === 'question' && block.def?.text);
const register = () => { if (ready() && block.kind === 'question') call('question', { block: block.id, def: block.def }).catch(() => {}); };
let told = false, settle, retry;
function showing() { // called when the slide show view or visibility changes
  clearTimeout(settle); clearTimeout(retry);
  settle = setTimeout(async () => { // PowerPoint flickers briefly between slides, so wait for it to settle
    const on = reading && document.visibilityState === 'visible';
    if (!ready() || (!on && !told)) return;
    told = on;
    try { await call(on ? 'show' : 'hide', adhoc() ? { adhoc: true } : prompt() ? { block: block.id, prompt: prompt() } : on ? { block: block.id, def: block.def } : { block: block.id }); }
    catch (x) { if (on && x.status !== 409 && x.status !== 400) retry = setTimeout(showing, 2000); }
  }, 300);
}

// ---- slide view ----
function qr(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  svg.setAttribute('viewBox', `0 0 ${n + 8} ${n + 8}`); svg.setAttribute('class', 'qr'); svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code');
  path.setAttribute('d', d); path.setAttribute('fill', '#14181f'); svg.append(path);
  return svg;
}
/** A red arrow drawn as if by marker pen, pointing right at the code. */
function arrow() {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 130'); svg.setAttribute('class', 'arrow'); svg.setAttribute('aria-hidden', 'true');
  for (const [d, w] of [['M9 104C20 62 52 27 96 23c35-3 60 14 84 41', 8], ['M13 99C27 60 57 32 97 27c31-2 58 15 80 37', 5], ['M161 21c5 13 12 29 20 45-15-3-31-3-49 1', 8], ['M164 27c4 11 9 24 15 36-13-2-26-2-40 1', 4]]) {
    const p = document.createElementNS(NS, 'path');
    for (const [k, v] of Object.entries({ d, fill: 'none', stroke: '#d8231b', 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v);
    svg.append(p);
  }
  return svg;
}
const mineLive = () => snap?.code && snap.deck === block.deck;
const setBars = (els, ns) => { const top = Math.max(1, ...ns); els.forEach((el, i) => { el.style.width = ns[i] / top * 100 + '%'; el.className = ns[i] && ns[i] === top ? 'top' : ''; }); };

/** Sizes the slide view to the space that is really visible, whatever zoom PowerPoint has applied. */
function fit() {
  app.style.cssText = 'font-size:10px';
  const vv = window.visualViewport, full = app.getBoundingClientRect();
  if (!full.width || !full.height) return; // not laid out yet; a resize or repaint follows
  if (vv) { app.style.width = Math.min(1, vv.width / full.width) * 100 + '%'; app.style.height = Math.min(1, vv.height / full.height) * 100 + '%'; }
  const probe = h('div', { style: { position: 'absolute', width: '75em', height: '42.1875em', visibility: 'hidden' } });
  app.append(probe);
  const box = app.getBoundingClientRect(), p = probe.getBoundingClientRect();
  probe.remove();
  let size = 10 * Math.min(box.width / p.width, box.height / p.height);
  app.style.fontSize = size + 'px';
  for (let i = 0; i < 12 && (app.scrollHeight > app.clientHeight + 1 || app.scrollWidth > app.clientWidth + 1); i++) app.style.fontSize = (size *= .94) + 'px'; // long text
}
// Animations play only when something new arrives. A redraw goes straight to the finished picture.
let still = false;
function redraw() { if (onShow()) { scrollTo(0, 0); built = ''; still = true; try { slide(); } finally { still = false; } } }
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function count(el, n) { // a small nudge when a number goes up
  const was = el.textContent; el.textContent = n;
  if (!still && was !== '' && was !== String(n) && !calm.matches && !el.getAnimations().length) el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)' }, { transform: 'scale(1)' }], 300);
}

// The countdown in the corner of a question slide.
const ring = h('div', { className: 'ring', role: 'timer' }, h('span'));
let limit = 0, current = null; // seconds set for this question, and the question while it is on screen
function tick() {
  if (!limit || !(reading || preview)) return;
  const running = current?.open && current.left != null, ms = running ? current.left - (Date.now() - snap.at) : limit * 1000, say = seconds(ms);
  ring.hidden = !running && !(preview && !current);
  ring.firstChild.textContent = say; ring.classList.toggle('long', say.length > 2); ring.classList.toggle('soon', ms <= 5000);
  ring.style.setProperty('--p', Math.max(0, Math.min(100, ms / (limit * 10))) + '%');
}
setInterval(tick, 200);

let built = '', parts = {};
function slide() {
  const was = built;
  paint();
  if (built === was) return;
  const size = app.style.cssText; // measure again now that the numbers and faces are in place
  fit(); if (app.style.cssText !== size) paint();
}
function paint() {
  const root = (sig, make) => { if (built !== sig) { built = sig; parts = {}; app.className = 'slide' + (still ? '' : ' fresh') + (limit ? ' timed' : ''); app.replaceChildren(...make(), ...(limit ? [ring] : [])); tick(); fit(); } };
  limit = 0; current = null;
  document.body.style.background = prompt() ? block.bg || 'transparent' : '';
  if (block?.kind === 'session') {
    if (!mineLive()) return root('off' + !!key + error, () => [h('div', { className: 'fill' }, h('h1', {}, block.cfg.title || 'Q&A'), h('p', { style: { fontSize: '2em' } }, key ? 'This session is not live yet.' : 'Leave the slide show and enter your creator key first.'),
      error && h('p', { className: 'err', style: { fontSize: '1.5em' } }, error), key && h('div', {}, h('button', { onclick: goLive }, 'Go live')))]);
    root('join' + snap.code, () => [h('div', { className: 'join' }, h('div', { className: 'say' }, h('h1', {}, 'Your input is part of today’s presentation, so please scan the QR code'), h('p', { className: 'url' }, snap.url.replace(/^https?:\/\//, '')),
      h('div', {}, parts.n = h('span', { className: 'big', style: { color: 'var(--blue)' } }), parts.of = h('span', { className: 'of' })), parts.goal = h('div', { className: 'goal' }, h('i'))), arrow(), qr(snap.url))]);
    count(parts.n, snap.joined); parts.of.textContent = snap.target ? ` of ${snap.target} joined` : ' joined';
    parts.goal.hidden = !snap.target; parts.goal.firstChild.style.width = Math.min(100, snap.joined / (snap.target || 1) * 100) + '%';
    return;
  }
  if (block?.kind === 'asks') return endSlide(root);
  if (prompt()) return promptSlide(root);
  const d = adhoc() ? snap?.adhoc : block?.def;
  if (adhoc() && !d) return root('wait' + !!snap?.code, () => [h('div', { className: 'fill wait' }, koala(), h('h1', {}, 'Question coming up'), snap?.code ? '' : h('p', { className: 'foot2' }, 'No session is live'))]);
  if (!d?.text) return root('empty', () => [h('div', { className: 'fill' }, h('h1', {}, 'This question has not been set up'))]);
  const q = (adhoc() ? snap.q?.id === d.id : snap?.q?.block === block.id && snap.q.text === d.text && snap.q.type === d.type) ? snap.q : null, r = q?.results, answered = q?.answered ?? 0;
  limit = q?.secs ?? d.secs ?? 15; current = q; tick();
  const status = !key ? 'Enter your creator key in the block settings' : !snap?.code ? 'No session is live' : `${answered} of ${snap.joined} answered${q && !q.open ? '. Closed' : ''}`;
  if (d.type === 'pulse') return pulseSlide(root, d, q, status);
  if (!r) {
    root('vote' + JSON.stringify(d), () => [h('h1', { className: d.text.length > 80 ? 'ask-long' : 'ask-big' }, d.text), h('div', { className: 'vote' }, h('div', {}, choices(d)),
      h('div', {}, parts.n = h('div', { className: 'big' }), parts.of = h('div', { className: 'of' })))]);
    count(parts.n, snap?.code && key ? answered : ''); parts.of.textContent = snap?.code && key ? status.replace(/^\d+ /, '') : status;
  } else if (r.places) rankSlide(root, d, q, r.places, status);
  else if (r.counts) {
    const stars = d.type === 'stars', order = stars ? [4, 3, 2, 1, 0] : d.opts.map((_, i) => i);
    root('bars' + q.id, () => [h('h1', { className: d.text.length > 80 ? 'ask-long' : 'ask-big' }, d.text), h('div', { className: 'fill' }, order.map(i => h('div', { className: stars ? 'res rate' : 'res' }, stars ? h('div', { className: 'five', role: 'img', 'aria-label': `${i + 1} of 5 stars` }, [0, 1, 2, 3, 4].map(k => star(k <= i))) : h('b', {}, 'ABCD'[i]), h('span', {}, d.opts[i]), h('div', { className: 't' }, h('i')), h('span', { className: 'n' })))), parts.st = h('p', { className: 'foot2' })]);
    setBars([...app.querySelectorAll('.t i')], order.map(i => r.counts[i]));
    app.querySelectorAll('.n').forEach((el, k) => { const c = r.counts[order[k]]; el.replaceChildren(`${answered ? Math.round(c / answered * 100) : 0}% `, h('small', {}, `(${c})`)); });
    parts.st.textContent = (stars && answered ? `Average ${average(r.counts)} out of 5. ` : '') + status;
  } else {
    root('words' + q.id, () => [h('h1', { className: d.text.length > 80 ? 'ask-long' : 'ask-big' }, d.text), h('div', { className: 'words' }, parts.cloud = h('div', { className: 'cloud' }), h('div', {}, parts.head = h('p', { className: 'foot2' }), parts.rank = h('div'))), parts.st = h('p', { className: 'foot2' })]);
    const sig = JSON.stringify(r.words) + app.style.cssText;
    if (parts.sig !== sig) {
      parts.sig = sig; cloud(parts.cloud, r.words);
      const top = r.words.slice(0, 5);
      parts.head.textContent = top.length ? 'Top answers' : 'No answers yet';
      while (parts.rank.children.length > top.length) parts.rank.lastChild.remove();
      while (parts.rank.children.length < top.length) parts.rank.append(h('div', { className: 'rank' }, h('span'), h('div', { className: 't' }, h('i')), h('span', { style: { fontWeight: 600 } })));
      top.forEach(([w, n], i) => { const [name, , num] = parts.rank.children[i].children; name.textContent = w; num.textContent = n; });
      setBars([...parts.rank.querySelectorAll('i')], top.map(x => x[1]));
    }
    parts.st.textContent = `${r.total} answer${r.total === 1 ? '' : 's'} from ${answered} ${answered === 1 ? 'person' : 'people'}`;
  }
}
/** What people are choosing between, while the answers are still coming in. */
function choices(d) {
  const say = t => h('p', { style: { fontSize: '2.25em' } }, t);
  if (d.type === 'open') return say('Type your answer on your phone');
  if (d.type === 'stars') return h('div', { className: 'scale' }, d.opts.map(o => h('div', {}, star(), h('p', {}, o))));
  if (d.type === 'rank') return [say('Drag these into order on your phone'), h('ul', { className: 'items' }, d.opts.map(o => h('li', {}, o)))];
  return d.opts.map((o, i) => h('div', { className: 'choice' }, h('b', {}, 'ABCD'[i]), h('span', {}, o)));
}
/** Longest bar = most important. Rows glide when the order changes. */
function rankSlide(root, d, q, places, status) {
  root('rank' + q.id, () => { parts.rows = d.opts.map(o => h('div', { className: 'res' }, h('b'), h('span', {}, o), h('div', { className: 't' }, h('i')), h('span', { className: 'n' })));
    return [h('h1', { className: d.text.length > 80 ? 'ask-long' : 'ask-big' }, d.text), parts.box = h('div', { className: 'fill' + (d.opts.length > 4 ? ' tight' : '') }, parts.rows), parts.st = h('p', { className: 'foot2' })]; });
  const order = places.length ? places : d.opts.map((_, i) => [i, null]), was = parts.rows.map(r => r.offsetTop);
  if (order.some(([i], k) => parts.box.children[k] !== parts.rows[i])) {
    parts.box.append(...order.map(([i]) => parts.rows[i]));
    if (!still && !calm.matches) parts.rows.forEach((r, i) => { const by = was[i] - r.offsetTop; if (by) r.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 450, easing: 'ease-out' }); });
  }
  order.forEach(([i, avg], k) => { const [b, , t, n] = parts.rows[i].children, bar = t.firstChild; b.textContent = k + 1; n.textContent = avg === null ? '' : avg.toFixed(1); bar.style.width = avg === null ? 0 : (d.opts.length + 1 - avg) / d.opts.length * 100 + '%'; bar.className = k === 0 && avg !== null ? 'top' : ''; });
  parts.st.textContent = `Average place, where 1 is most important. ${status}`;
}
/** Questions saved for the end. As each is marked done it drops off and any that did not fit move up. */
function endSlide(root) {
  const all = snap?.end ?? [];
  if (!snap?.code || !all.length) return root('noend' + !!snap?.code, () => [h('div', { className: 'fill wait' }, koala(), h('h1', {}, snap?.code ? 'No questions waiting' : 'Your questions'), snap?.code ? '' : h('p', { className: 'foot2' }, 'No session is live'))]);
  root('end', () => [h('h1', { className: 'ask-big' }, 'Your questions'), parts.list = h('ul', { className: 'asks' }), parts.st = h('p', { className: 'foot2' })]);
  const sig = JSON.stringify(all);
  if (parts.sig === sig) return;
  parts.sig = sig;
  const { list } = parts, old = new Map([...list.children].map(li => [li.ask, li])), tall = () => list.scrollHeight > list.clientHeight + 1;
  list.replaceChildren(...all.map(a => old.get(a.id) ?? h('li', { ask: a.id, className: still ? '' : 'new' }, a.text)));
  parts.st.textContent = '\u00a0';
  for (const size of [3, 2.6, 2.2, 1.9]) { list.style.fontSize = size + 'em'; if (!tall()) break; } // the largest size that fits
  while (tall() && list.children.length > 1) list.lastChild.remove();
  const more = all.length - list.children.length;
  if (more) parts.st.textContent = `and ${more} more`;
}
/** Just an icon, to sit in the corner of a normal slide. The white edge keeps it visible on dark slides. */
function promptSlide(root) {
  root(block.kind, () => {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), links = block.kind === 'links';
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', links ? 'Links are open on your phone' : 'Ask a question on your phone');
    const lines = links ? ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'] : ['M7 8.2a5 5 0 1 1 7.6 4.3C12.9 13.5 12 14.5 12 16', 'M12 20.6h.01'];
    for (const [stroke, width] of [['#fff', links ? 3.4 : 4.4], ['#0057b7', links ? 2.2 : 3]]) for (const d of lines) {
      const p = document.createElementNS(NS, 'path');
      for (const [k, v] of Object.entries({ d, fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v);
      svg.append(p);
    }
    return [svg];
  });
  app.classList.add('icon'); app.classList.toggle('off', !snap?.code || !key); // faint until a session is live
}
function pulseSlide(root, d, q, status) {
  const goal = q?.goal ?? d.goal ?? 80, p = pulse(q, snap?.joined ?? 0), thumb = e => h('span', { className: 'emoji', 'aria-hidden': 'true' }, e);
  root('pulse' + JSON.stringify(d), () => [h('h1', { className: d.text.length > 80 ? 'ask-long' : 'ask-big' }, d.text), h('div', { className: 'fill mood' }, parts.face = h('div'), parts.say = h('p', { className: 'say2' }),
    h('div', { className: 'meter' }, parts.fill = h('i'), h('u', { style: { left: goal + '%' } })), h('div', { className: 'votes' }, h('span', {}, thumb('👍'), parts.up = h('strong')), h('span', {}, `Target ${goal}%`), h('span', {}, thumb('👎'), parts.down = h('strong')))), parts.st = h('p', { className: 'foot2' })]);
  if (parts.met !== p.met) { parts.met = p.met; const f = face(p.met); parts.face.replaceChildren(f); if (!still && !calm.matches) f.animate([{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'ease-out' }); }
  parts.say.textContent = p.say; parts.fill.style.width = p.pct + '%'; parts.fill.className = p.met ? '' : 'top';
  count(parts.up, p.up); count(parts.down, p.down);
  parts.st.textContent = `${p.pct}% thumbs up. ${status}`;
}
/** Places words from the middle outwards. Letter area, not height, follows the count. */
function cloud(box, words) {
  const em = parseFloat(getComputedStyle(app).fontSize), W = box.clientWidth, H = box.clientHeight, top = words[0]?.[1] ?? 1, placed = [], ctx = document.createElement('canvas').getContext('2d');
  const old = new Map([...box.children].map(e => [e.textContent, e])), tint = w => [...w].reduce((a, c) => a + c.charCodeAt(0), 0) % 2 ? 'var(--ink)' : 'var(--blue)';
  words.forEach(([w, n]) => {
    let size = Math.max(1.4, 5.8 * Math.sqrt(n / top)) * em;
    ctx.font = `600 ${size}px Barlow, "DIN Alternate", sans-serif`;
    let tw = ctx.measureText(w).width;
    if (tw > W * .95) { size *= W * .95 / tw; tw = W * .95; }
    const pad = em * .5, th = size * 1.05;
    for (let t = 0; t < 900; t++) {
      const a = t * .35, x = W / 2 + a * em * .28 * Math.cos(a) - tw / 2, y = H / 2 + a * em * .17 * Math.sin(a) - th / 2;
      if (x < 0 || y < 0 || x + tw > W || y + th > H) continue;
      if (placed.some(p => x < p.x + p.w + pad && x + tw + pad > p.x && y < p.y + p.h + pad / 3 && y + th + pad / 3 > p.y)) continue;
      placed.push({ x, y, w: tw, h: th });
      const el = old.get(w) ?? h('span', { className: still ? '' : 'new', style: { color: tint(w) } }, w); // words already there glide to their new place
      Object.assign(el.style, { left: x + 'px', top: y + 'px', fontSize: size + 'px' });
      if (!old.delete(w)) box.append(el);
      break;
    }
  });
  for (const el of old.values()) el.remove();
}

// ---- settings view ----
const field = (label, input) => { input.id ||= 'f' + id(); return h('div', { className: 'field' }, h('label', { for: input.id }, label), input); };
const text = (value, props = {}) => h('input', { value: value ?? '', autocomplete: 'off', ...props });
let msg;
const tell = (t, bad) => { msg.textContent = t; msg.className = bad ? 'err' : 'grey'; };
const attempt = fn => async e => { e?.preventDefault(); try { await fn(); } catch (x) { tell(x.message, true); } };

async function goLive() {
  try { await call('live', { deck: block.deck, cfg: block.cfg }); error = ''; } catch (x) { error = x.message; }
  built = ''; draw();
}
function edit() {
  built = ''; document.body.style.background = ''; app.className = 'edit'; app.style.cssText = ''; msg = h('p', { className: 'grey', role: 'status' });
  if (!key) {
    const k = h('input', { type: 'password', autocomplete: 'off' });
    app.replaceChildren(h('form', { className: 'stack', onsubmit: e => { e.preventDefault(); key = k.value.trim(); error = ''; try { localStorage.setItem('qanda-key', key); } catch {} draw(); connect(); } },
      h('h1', {}, 'Connect this block'), h('p', {}, 'Enter your creator key. It stays on this computer and is not saved in the presentation.'), field('Creator key', k), h('p', { className: 'err', role: 'alert' }, error), h('div', {}, h('button', {}, 'Connect'))));
    return;
  }
  if (!block) {
    const make = async b => { block = { id: id(), ...b }; try { await save(); } catch (x) { error = x.message; } draw(); };
    app.replaceChildren(h('h1', {}, 'What goes on this slide?'), h('div', { className: 'row' }, h('button', { onclick: () => make({ kind: 'session', deck: id(), cfg: { ...EMPTY } }) }, 'Join code and settings'), h('button', { onclick: () => make({ kind: 'question', def: { type: 'four', text: '', opts: [], max: 1, hide: true } }) }, 'A question'),
      h('button', { className: 'alt', onclick: () => make({ kind: 'adhoc' }) }, 'Ad hoc questions'), h('button', { className: 'alt', onclick: () => make({ kind: 'asks' }) }, 'Questions for the end'),
      h('button', { className: 'alt', onclick: () => make({ kind: 'links', link: 0 }) }, 'Open links on phones'), h('button', { className: 'alt', onclick: () => make({ kind: 'invite' }) }, 'Ask for questions')),
      h('p', { className: 'grey' }, 'Use one join slide near the start, then one question on each question slide. An ad hoc slide shows questions you write on your phone. A questions slide lists what students asked for the end. The last two open a page on every phone.'));
    return;
  }
  block.kind === 'session' ? editSession() : adhoc() ? editAdhoc() : block.kind === 'asks' ? editEnd() : prompt() ? editPrompt() : editQuestion();
}
function editAdhoc() {
  app.replaceChildren(h('h1', {}, 'Ad hoc questions'), h('p', {}, 'This slide has no question of its own. Write questions in the Ad hoc tab on your presenter phone, before or during the talk, and choose which one to ask.'),
    h('p', {}, 'The question opens when you reach this slide. If you are already here, it opens as soon as you choose it. One of these slides is enough for as many questions as you like.'),
    h('div', {}, h('button', { className: 'alt', onclick: () => { preview = true; draw(); } }, 'Preview slide')));
}
function editEnd() {
  app.replaceChildren(h('h1', {}, 'Questions for the end'), h('p', {}, 'This slide lists the questions students sent for the end, oldest first and without names. Put it near the end of your talk.'),
    h('p', {}, 'Tap Done next to a question on your presenter phone to take it off the slide. Questions caught by the word filter are never shown.'),
    h('div', {}, h('button', { className: 'alt', onclick: () => { preview = true; draw(); } }, 'Preview slide')));
}
function editPrompt() {
  const keep = change => attempt(async () => { Object.assign(block, change()); await save(); editPrompt(); tell('Saved. Remember to save the presentation too.'); });
  const code = text(block.bg, { maxLength: 7, placeholder: '#1F3A6E', className: 'hex', 'aria-label': 'Colour code' }), back = (bg, label) => h('button', { type: 'button', className: 'pick', 'aria-pressed': String((block.bg ?? '') === bg), onclick: keep(() => ({ bg })) }, label);
  const see = h('form', { className: 'stack', onsubmit: keep(() => { const bg = '#' + code.value.trim().replace(/^#/, ''); if (!/^#[0-9a-f]{6}$/i.test(bg)) throw new Error('Type a colour code such as #1F3A6E.'); return { bg }; }) },
    h('p', {}, 'The slide shows only a small icon. Shrink this block and drag it to a corner. To change these settings later, make it bigger again.'),
    h('strong', {}, 'Behind the icon'), h('div', { className: 'row' }, back('', 'Transparent'), back('#ffffff', 'White'), code, h('button', { className: 'alt' }, 'Use this colour')),
    h('p', { className: 'grey' }, 'If PowerPoint shows a white box around the icon, enter your slide’s background colour here.'), msg,
    h('div', {}, h('button', { type: 'button', className: 'alt', onclick: () => { preview = true; draw(); } }, 'Preview icon')));
  if (block.kind === 'invite') return app.replaceChildren(h('h1', {}, 'Ask for questions'), h('p', {}, 'When you reach this slide, the Ask a question page opens on every phone with “At the end” selected.'),
    h('p', {}, 'It closes when you move on, unless someone is still typing. Add a Questions for the end slide later to show what they sent.'), see);
  const known = snap?.links ?? [], names = known.length ? known.map((l, i) => `${i + 1}. ${l.name}`) : [1, 2, 3, 4, 5].map(n => 'Link ' + n), now = block.link ?? 0;
  if (now > names.length) for (let n = names.length + 1; n <= now; n++) names.push(`Link ${n} (missing)`);
  const pick = (n, label) => h('button', { className: 'pick', 'aria-pressed': String(now === n), onclick: keep(() => ({ link: n })) }, label);
  app.replaceChildren(h('h1', {}, 'Open links on phones'), h('p', {}, 'When you reach this slide, the Links page opens on every phone. Choose a link to flash.'), h('div', { className: 'row' }, names.map((l, i) => pick(i + 1, l)), pick(0, 'None, just open Links')),
    h('p', { className: 'grey' }, known.length ? 'These are the links in your live session. Change them in the session settings on your join slide.' : 'Numbers follow the order in your session settings. Names appear here once your session is live.'), see);
}
function editQuestion() {
  const f = questionForm(block.def), hide = h('input', { type: 'checkbox', checked: block.def.hide }), hideRow = h('label', { className: 'check' }, hide, 'Hide results until time is up or I show them');
  const live = () => { hideRow.hidden = f.type === 'pulse'; }; // a pulse always shows live
  f.el.addEventListener('click', live); live();
  app.replaceChildren(h('form', { className: 'stack', onsubmit: attempt(async () => {
    block.def = { ...f.value(), hide: hide.checked }; await save(); register(); tell('Saved. Remember to save the presentation too.');
  }) }, h('h1', {}, 'Question on this slide'), f.el, hideRow, msg,
    h('div', { className: 'row' }, h('button', {}, 'Save'), h('button', { type: 'button', className: 'alt', onclick: () => { preview = true; draw(); } }, 'Preview slide'))));
}
function editSession() {
  const c = block.cfg, title = text(c.title, { maxLength: 100 }), num = v => text(v, { type: 'number', min: 0 }), target = num(c.target), talk = num(c.talkMin), qa = num(c.qaMin), blocked = text(c.blocked.join(', '));
  const links = [0, 1, 2, 3, 4].map(i => [text(c.links[i]?.name, { maxLength: 60, 'aria-label': `Link ${i + 1} name`, placeholder: 'Name' }), text(c.links[i]?.url, { 'aria-label': `Link ${i + 1} address`, placeholder: 'https://' })]);
  const store = async () => {
    block.cfg = { title: title.value.trim(), target: +target.value || 0, talkMin: +talk.value || 0, qaMin: +qa.value || 0, blocked: blocked.value.split(',').map(s => s.trim()).filter(Boolean), links: links.map(([n, u]) => ({ name: n.value.trim(), url: u.value.trim() })).filter(l => l.url) };
    await save();
    if (mineLive()) await call('config', { deck: block.deck, cfg: block.cfg });
  };
  parts = { phone: h('div', { className: 'stack' }), go: h('button', { type: 'button' }), clear: h('button', { type: 'button', className: 'alt' }), list: h('div') };
  app.replaceChildren(h('form', { className: 'stack', onsubmit: attempt(async () => { await store(); tell('Saved. Remember to save the presentation too.'); }) }, h('h1', {}, 'Session settings'),
    h('div', { className: 'split' }, h('div', { className: 'stack' }, field('Session name', title), h('div', { className: 'three' }, field('People to wait for', target), field('Presentation (min)', talk), field('Q&A (min)', qa)),
      field('Extra blocked words, separated by commas', blocked), h('h2', {}, 'Links for students (up to 5)'), links.map(p => h('div', { className: 'pair' }, p))), parts.phone),
    msg, h('div', { className: 'row' }, h('button', {}, 'Save'), parts.go, parts.clear, h('button', { type: 'button', className: 'alt', onclick: () => { preview = true; draw(); } }, 'Preview slide'))), h('h2', {}, 'Your sessions'), parts.list);
  let armed = false;
  parts.go.onclick = attempt(async () => {
    if (mineLive() && !armed) { armed = true; parts.go.textContent = 'Start a new session? Press again'; return; }
    armed = false; await store(); await call('live', { deck: block.deck, cfg: block.cfg }); tell(`You are live. Students can join until the session is deleted${snap?.hours ? `, ${hours(snap.hours)} from now` : ''}.`);
  });
  const calmDown = () => { clearTimeout(sure); sure = 0; parts.clear.textContent = 'Clear test data'; parts.clear.className = 'alt'; };
  let sure = 0;
  calmDown();
  parts.clear.onclick = attempt(async () => {
    if (!sure) { sure = setTimeout(calmDown, 6000); parts.clear.textContent = 'Delete all names, answers and questions? Press again'; parts.clear.className = 'yes'; return; }
    calmDown(); await call('clear', { code: snap.code });
    tell('Cleared and ready to go live. Your codes are the same, and the time until deletion starts again now. Anyone who had joined needs to join again.'); sideSession();
  });
  sideSession();
}
let sideSig;
async function sideSession() {
  parts.go.textContent = mineLive() ? 'Start a new session' : 'Go live'; parts.go.className = mineLive() ? 'alt' : 'yes'; parts.clear.hidden = !mineLive();
  parts.phone.replaceChildren(h('h2', {}, 'Your presenter phone'), ...(mineLive() ? [qr(snap.presenterUrl), h('p', { className: 'grey small' }, 'Private. Never shown in the slide show.')] : [h('p', { className: 'grey' }, 'The code appears here when you go live.')]));
  const into = parts.list;
  try {
    const all = await call('sessions');
    const get = (s, kind) => attempt(async () => { const { path } = await call('export', { code: s.code, kind }), url = location.origin + path; window.Office?.context?.ui?.openBrowserWindow ? Office.context.ui.openBrowserWindow(url) : window.open(url); });
    into.replaceChildren(...(all.length ? all.map(s => h('div', { className: 'sess' }, h('div', {}, h('strong', {}, s.title || s.code), h('p', { className: 'grey small' }, `${new Date(s.started).toLocaleString()}, ${s.joined} joined. ${s.hold ? 'Kept until you release it' : 'Deletes ' + new Date(s.expires).toLocaleString()}`)),
      h('button', { className: 'alt', onclick: get(s, 'report') }, 'Report'), h('button', { className: 'alt', onclick: get(s, 'data') }, 'Spreadsheet'), h('button', { className: 'alt', onclick: get(s, 'incident') }, 'Incident log'),
      h('button', { className: s.hold ? 'yes' : 'alt', onclick: attempt(async () => { await call('hold', { code: s.code, on: !s.hold }); sideSession(); }) }, s.hold ? 'Release' : 'Keep for investigation'))) : [h('p', { className: 'grey' }, 'None yet.')]));
  } catch (x) { tell(x.message, true); }
}

// ---- which view to show ----
function draw() {
  const show = onShow();
  document.body.classList.toggle('show', show); back.hidden = !preview || reading || tiny();
  if (!show) return edit();
  redraw();
}
const back = h('button', { id: 'back', hidden: true, onclick: () => { preview = false; draw(); } }, 'Back to settings');
document.body.append(back);
let linkSig;
function update() {
  if (onShow()) return slide();
  if (block?.kind === 'links' && linkSig !== JSON.stringify(snap.links)) { linkSig = JSON.stringify(snap.links); return draw(); }
  if (block?.kind === 'session' && parts.phone && sideSig !== snap.code) { sideSig = snap.code; sideSession(); }
}
function setView(v) { reading = v === 'read'; if (reading) preview = false; sideSig = undefined; draw(); repaint(); register(); showing(); }

// If someone clicks the block during a show it takes the keyboard, so pass slide keys on to PowerPoint.
addEventListener('keydown', e => {
  if (!reading || e.target.closest?.('input,textarea')) return;
  const next = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(e.key), back = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(e.key);
  if (!next && !back || (e.target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter'))) return;
  e.preventDefault();
  window.Office?.context?.document?.goToByIdAsync?.(next ? Office.Index.Next : Office.Index.Previous, Office.GoToType.Index, () => {});
});
// PowerPoint hides and reshows the first slide as a show starts, and may leave it unpainted, so draw it again.
let repaints = [];
function repaint() { repaints.forEach(clearTimeout); repaints = [50, 400, 1500].map(ms => setTimeout(() => { redraw(); diag('drawn ' + ms); }, ms)); }
document.addEventListener('visibilitychange', () => { const on = document.visibilityState === 'visible'; on ? connect() : disconnect(); if (on) repaint(); showing(); });
let sized; const resized = () => { clearTimeout(sized); sized = setTimeout(() => { prompt() ? draw() : redraw(); diag('resized'); }, 60); };
addEventListener('resize', resized); window.visualViewport?.addEventListener('resize', resized);

// Local development only: sizes and errors go to data/plugin.log to help find display problems.
function diag(event) {
  if (location.hostname !== 'localhost' || !key) return;
  const box = s => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && [b.x, b.y, b.width, b.height].map(Math.round); }, vv = window.visualViewport;
  call('diag', { event, kind: block?.kind, reading, visible: document.visibilityState, view: built.slice(0, 12), inner: [innerWidth, innerHeight], vv: vv && [vv.width, vv.height, vv.scale].map(n => +n.toFixed(2)),
    dpr: devicePixelRatio, zoom: [document.documentElement.style.zoom, document.body.style.zoom], font: app.style.fontSize, app: box('#app'), h1: box('h1'), qr: box('.qr') }).catch(() => {});
}
addEventListener('error', e => diag('error ' + e.message)); addEventListener('unhandledrejection', e => diag('error ' + (e.reason?.message ?? e.reason)));

const boot = info => {
  if (info && inPowerPoint(info.host)) {
    const doc = Office.context.document;
    settings = doc.settings; block = settings.get('block') ?? undefined;
    doc.getActiveViewAsync(r => setView(r.value));
    doc.addHandlerAsync(Office.EventType.ActiveViewChanged, e => setView(e.activeView));
  } else { settings = pageSettings; block = settings.get('block') ?? undefined; setView(location.hash === '#read' ? 'read' : 'edit'); addEventListener('hashchange', () => setView(location.hash === '#read' ? 'read' : 'edit')); }
  connect();
};
window.Office ? Office.onReady(boot) : boot(null);
