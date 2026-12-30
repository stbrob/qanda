// Everything on screen is built from text nodes, so nothing a person types can become markup.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('aria-') || k === 'for' || k === 'role') el.setAttribute(k, v);
    else if (v !== undefined) el[k] = v;
  }
  el.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return el;
}
export const hours = n => `${n} hour${n === 1 ? '' : 's'}`;
export const credit = () => h('p', { className: 'credit grey small' }, 'Vibe coded by Robert Estherby with Claude. ', h('a', { href: 'https://github.com/stbrob/qanda', target: '_blank', rel: 'noopener noreferrer' }, 'Open source'));
export const $ = id => document.getElementById(id);

export async function api(path, data, headers = {}) {
  let res;
  try {
    res = await fetch(path, data === undefined ? { headers } : { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data) });
  } catch { throw Object.assign(new Error('No connection. Try again.'), { status: 0 }); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error ?? 'Something went wrong.'), { status: res.status });
  return out;
}

/** Shows rows of bars that share one left edge and one scale. */
export function bars(rows) {
  const top = Math.max(1, ...rows.map(r => r.n));
  return rows.map(r => h('div', { className: 'bar' }, h('span', {}, r.label),
    h('div', { className: 't' }, h('i', { className: r.n && r.n === top ? 'top' : '', style: { width: r.n / top * 100 + '%' } })), h('strong', {}, r.note ?? String(r.n))));
}

/** A star with softly rounded points. The colours come from the style sheet. */
export function star(on = true) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'star' + (on ? ' on' : '')); svg.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 2; i++) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M12 3.2l2.72 5.51 6.08.88-4.4 4.29 1.04 6.06L12 17.08l-5.44 2.86 1.04-6.06-4.4-4.29 6.08-.88z'); svg.append(p); }
  return svg;
}

/** Whole seconds to show for the time left, so it reads 15 at the start and 0 at the end. */
export const seconds = ms => { const t = Math.max(0, Math.ceil(ms / 1000)); return t < 100 ? String(t) : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

/** Where a pulse stands. It needs answers from half the room first, so one early thumbs up is not 100%. */
export function pulse(q, joined) {
  const [up, down] = q?.results?.counts ?? [0, 0], n = up + down, pct = n ? Math.floor(up / n * 100) : 0, enough = n > 0 && n >= joined / 2, met = enough && pct >= (q?.goal ?? 80);
  return { up, down, pct, met, say: met ? 'Good to move on' : enough ? 'Not there yet' : 'Waiting for more answers' };
}
export const face = met => h('span', { className: 'emoji face' + (met ? ' met' : ''), role: 'img', 'aria-label': met ? 'Smiling face' : 'Neutral face' }, met ? '🙂' : '😐');
export const average = counts => { const n = counts.reduce((a, b) => a + b, 0); return n ? (counts.reduce((t, c, i) => t + c * (i + 1), 0) / n).toFixed(1) : '0'; };

/** Live updates that recover by themselves. `lost` runs when the session is gone. */
export function live(url, onData, lost) {
  const bar = h('div', { className: 'offline', role: 'status', hidden: true }, 'Reconnecting…');
  document.body.append(bar);
  let es, timer;
  const start = () => {
    es = new EventSource(url);
    es.onopen = () => { clearTimeout(timer); timer = 0; bar.hidden = true; };
    es.onmessage = e => onData(JSON.parse(e.data));
    es.onerror = async () => {
      timer ||= setTimeout(() => { bar.hidden = false; }, 1500);
      if (es.readyState !== EventSource.CLOSED) return; // the browser is already retrying
      const { status, joined } = await fetch(url.replace(/\/stream$/, '')).then(async r => ({ status: r.status, ...(await r.json().catch(() => ({}))) }), () => ({ status: 0 }));
      if (status === 200 && joined === false) return location.reload(); // the session was cleared while this phone was away
      if (status === 410 || status === 404) { bar.remove(); return lost(); }
      setTimeout(start, 2000 + Math.random() * 4000);
    };
  };
  start();
}

const KOALA = ['..GGGG............GGGG..', '.GGGGGG..GGGGGG..GGGGGG.', 'GGWWGGGGGGGGGGGGGGGGWWGG', 'GWWWWGGGGGGGGGGGGGGWWWWG',
  'GWWWWGGGGGGGGGGGGGGWWWWG', 'GGWWGGGGGGGGGGGGGGGGWWGG', '.GGGGGGGGGNNNNGGGGGGGGG.', '..GG.GEEEGNNNNGEEEG.GG..', '.....GGGGGNNNNGGGGG.....',
  '.....GWWGGNNNNGGWWG.....', '......GWWWWNNWWWWG......', '....GGGGWWWWWWWWGGGG....', '...GGGGGGWWWWWWGGGGGG...', '..GGGGGGGWWWWWWGGGGGGG..'];
export function koala() {
  const NS = 'http://www.w3.org/2000/svg', s = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const svg = s('svg', { viewBox: '-3 0 32 24', class: 'koala', role: 'img', 'aria-label': 'A koala asleep on a branch', 'shape-rendering': 'crispEdges' });
  const rect = (g, x, y, w, ht, fill) => g.append(s('rect', { x, y, width: w + .03, height: ht + .03, fill }));
  const body = s('g', { class: 'kb' }), colour = { G: '#8d96a3', W: '#e6e9ed', N: '#14181f', E: '#14181f' };
  KOALA.forEach((r, y) => [...r].forEach((c, x) => c !== '.' && rect(body, x, y + 6, 1, 1, colour[c])));
  svg.append(body);
  rect(svg, -3, 20, 32, 2, '#7a5236'); rect(svg, -3, 22, 32, 1, '#59391f'); rect(svg, 3, 19, 4, 3, '#6d7683'); rect(svg, 17, 19, 4, 3, '#6d7683');
  for (const [x, y, z, cls] of [[20.5, 3, .6, 'z1'], [24.5, 0, .8, 'z2']]) {
    const g = s('g', { class: cls });
    for (const [a, b, w] of [[0, 0, 4], [2, 1, 1], [1, 2, 1], [0, 3, 4]]) rect(g, x + a * z, y + b * z, w * z, z, '#0057b7');
    svg.append(g);
  }
  return svg;
}
