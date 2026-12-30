import { $, api, credit, h, hours, koala, live, seconds, star } from '/common.js';
const app = $('app'), code = location.pathname.slice(1).toLowerCase(), base = '/api/s/' + code;
let me, state = { q: null, links: [] }, slot = 0, draft = {};
app.className = 'phone';

const ended = msg => app.replaceChildren(h('div', { className: 'mid stack wait' }, koala(), h('h1', {}, msg)));

function join(info) {
  const err = h('p', { className: 'err', role: 'alert' }), name = h('input', { id: 'name', maxLength: 24, autocomplete: 'off', placeholder: info.suggestion.name }), go = h('button', {}, 'Join');
  app.replaceChildren(h('form', {
    className: 'mid stack', onsubmit: async e => {
      e.preventDefault(); go.disabled = true; err.textContent = '';
      try { me = await api(base + '/join', { name: name.value.trim() || info.suggestion.name, colour: info.suggestion.colour }); start(); }
      catch (x) { err.textContent = x.message; go.disabled = false; }
    },
  }, info.title && h('p', { className: 'grey' }, info.title), h('h1', {}, 'You are joining as'),
    h('div', { className: 'who', style: { border: 0 } }, h('span', { className: 'dot', style: { background: info.suggestion.hex, width: '64px', height: '64px' } }), h('strong', { style: { fontSize: '32px' } }, info.suggestion.name)),
    h('label', { for: 'name' }, 'Use a different name (optional)'), name, err, go),
    h('p', { className: 'grey small' }, `Your name, answers, IP address and a device ID are recorded in case an incident needs investigating. They are normally deleted ${hours(info.hours)} after the session starts.`));
}

const who = h('div', { className: 'who' }), mid = h('div', { className: 'mid stack' });
const left = h('div', { className: 'left', role: 'timer', hidden: true }, h('strong'), h('div', {}, h('i')));
let ends = 0;
function drawLeft() {
  const q = state.q; left.hidden = !q || q.left == null;
  if (left.hidden) return;
  const ms = ends - Date.now();
  left.firstChild.textContent = ms > 0 ? `${seconds(ms)} ${ms > 99_000 ? 'min' : 'sec'} left` : 'Time’s up';
  left.classList.toggle('soon', ms <= 5000); left.lastChild.firstChild.style.width = Math.max(0, Math.min(100, ms / (q.secs * 10))) + '%';
}
const foot = h('div', { className: 'foot pair' }, h('button', { onclick: askSheet }, 'Ask a question'), h('button', { className: 'alt', onclick: linkSheet }, 'Links'));

function start() {
  app.replaceChildren(who, left, mid, foot);
  setInterval(drawLeft, 200);
  live(base + '/stream', d => {
    if (d.reset) return void setTimeout(() => location.reload(), Math.random() * 1500); // cleared, so join again; spread out to be gentle on the server
    if (d.me) me = d.me;
    const same = d.q?.id === state.q?.id && state.ready && (d.q || d.title === state.title);
    state = { ...d, ready: true };
    ends = Date.now() + (d.q?.left ?? 0); drawLeft();
    drawWho();
    if (!same) { slot = 0; draft = {}; drawMid(); mid.classList.remove('fresh'); void mid.offsetWidth; mid.classList.add('fresh'); setTimeout(() => mid.classList.remove('fresh'), 500); } // a redraw would wipe a half-typed answer
    if (d.prompt?.id !== prompted) { prompted = d.prompt?.id; openPrompt(d.prompt); }
  }, () => ended('This session has ended'));
}
const drawWho = () => who.replaceChildren(h('span', { className: 'dot', style: { background: me.colour } }), h('strong', {}, me.name), h('button', { className: 'plain', onclick: nameSheet }, 'Change name'));

function drawMid(note = '', bad = false) {
  const q = state.q, mine = (q && me.answers[q.id]) ?? [];
  mid.classList.toggle('wait', !q);
  if (!q) return mid.replaceChildren(state.title ? h('p', { className: 'talk' }, state.title) : '', koala(), h('h1', {}, 'Nothing to answer yet'), h('p', { className: 'grey' }, 'The next question will appear here by itself.'));
  const msg = h('p', { className: bad ? 'err' : 'grey', role: 'status' }, note);
  const save = async (v, n) => {
    try {
      me = await api(base + '/answer', { q: q.id, v, slot: n });
      if (state.q?.id !== q.id) return;
      const count = me.answers[q.id].length; slot = q.max > 1 ? count : 0; draft = {};
      drawMid(q.max > 1 && count < q.max ? 'Answer saved.' : 'Answer saved. You can change it until this question closes.');
    } catch (x) { if (state.q?.id === q.id) drawMid(x.message, true); }
  };
  if (q.type === 'rank') return mid.replaceChildren(h('h1', {}, q.text), h('p', { className: 'grey' }, 'Drag into order, most important at the top.'), rankList(q, mine[0]),
    h('button', { className: 'send', onclick: () => save(draft.order, 0) }, mine[0] ? 'Change ranking' : 'Send ranking'), msg);
  if (q.type === 'stars') return mid.replaceChildren(h('h1', {}, q.text), h('div', { className: 'stars' }, q.opts.map((o, i) =>
    h('button', { className: i <= (mine[0] ?? -1) ? 'on' : '', 'aria-pressed': String(mine[0] === i), 'aria-label': `${i + 1} of 5, ${o}`, onclick: () => save(i, 0) }, star(i <= (mine[0] ?? -1)), h('span', {}, o)))), msg);
  if (q.type === 'pulse') return mid.replaceChildren(h('h1', {}, q.text), h('div', { className: 'pair' }, ['👍', '👎'].map((e, i) =>
    h('button', { className: 'pick thumb', 'aria-pressed': String(mine[0] === i), onclick: () => save(i, 0) }, h('span', { className: 'emoji', 'aria-hidden': 'true' }, e), q.opts[i]))), msg);
  if (q.type !== 'open') return mid.replaceChildren(h('h1', {}, q.text), ...q.opts.map((o, i) =>
    h('button', { className: 'opt', 'aria-pressed': String(mine[0] === i), onclick: () => save(i, 0) }, h('b', {}, 'ABCD'[i]), h('span', {}, o))), msg);

  const many = q.max > 1;
  if (many && slot > mine.length) slot = mine.length;
  const full = many && slot >= q.max, old = mine[slot];
  const input = h('input', { id: 'answer', maxLength: 140, autocomplete: 'off', value: draft.v ?? old ?? '', oninput: e => { draft.v = e.target.value; } });
  mid.replaceChildren(h('h1', {}, q.text),
    full ? '' : h('form', { className: 'stack', onsubmit: e => { e.preventDefault(); save(input.value, slot); } },
      h('label', { for: 'answer' }, 'Your answer'), input, h('button', {}, old === undefined ? 'Send answer' : 'Change answer')),
    msg,
    // The count only makes sense when the presenter allows more than one answer.
    many && mine.length ? h('div', {}, h('h2', {}, `Sent: ${mine.length} of ${q.max}`), mine.map((a, i) =>
      h('div', { className: 'sent' }, h('span', {}, a), h('button', { className: 'plain', 'aria-label': 'Change ' + a, onclick: () => { slot = i; draft = {}; drawMid(); $('answer').focus(); } }, 'Change')))) : '');
}

/** A list to drag into order. The up buttons and arrow keys do the same without dragging. */
function rankList(q, sent) {
  if (!draft.order) { // a fresh shuffle for each person, so the presenter's order does not sway anyone
    draft.order = sent ? [...sent] : q.opts.map((_, i) => i);
    if (!sent) for (let i = draft.order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [draft.order[i], draft.order[j]] = [draft.order[j], draft.order[i]]; }
  }
  const list = h('ol', { className: 'ranks' }), calm = matchMedia('(prefers-reduced-motion: reduce)');
  const number = () => { draft.order = [...list.children].map((li, i) => { li.firstChild.textContent = i + 1; return li.item; }); };
  const swap = (li, other, after) => { // moves the neighbour, so the row being dragged keeps the pointer
    const from = other.offsetTop; after ? li.after(other) : li.before(other); number();
    if (!calm.matches) other.animate([{ transform: `translateY(${from - other.offsetTop}px)` }, { transform: 'none' }], 160);
  };
  for (const item of draft.order) {
    const li = h('li', { item }, h('b'), h('span', {}, q.opts[item]), h('button', { type: 'button', className: 'up', 'aria-label': `Move ${q.opts[item]} up`, onclick: () => li.previousElementSibling && swap(li, li.previousElementSibling, true),
      onkeydown: e => { const up = e.key === 'ArrowUp', o = up ? li.previousElementSibling : e.key === 'ArrowDown' ? li.nextElementSibling : null; if (o) { e.preventDefault(); swap(li, o, up); } } }, '↑'));
    let start = null;
    li.onpointerdown = e => { if (e.button || e.target.closest('button')) return; start = e.pageY; li.setPointerCapture(e.pointerId); li.classList.add('drag'); };
    li.onpointermove = e => {
      if (start === null) return;
      if (e.clientY < 70) scrollBy(0, -10); else if (e.clientY > innerHeight - 110) scrollBy(0, 10);
      for (let next; ;) {
        const move = e.pageY - start, up = li.previousElementSibling, down = li.nextElementSibling, was = li.offsetTop;
        if (down && move > down.offsetHeight / 2 + 4) next = down; else if (up && move < -up.offsetHeight / 2 - 4) next = up; else { li.style.transform = `translateY(${move}px)`; break; }
        swap(li, next, next === up); start += li.offsetTop - was;
      }
    };
    li.onpointerup = li.onpointercancel = () => { start = null; li.style.transform = ''; li.classList.remove('drag'); };
    list.append(li);
  }
  number();
  return list;
}

// ---- pages a slide opens on every phone ----
let prompted, opened = null;
const typing = d => !!d?.querySelector('textarea')?.value.trim();
function openPrompt(p) {
  if (opened?.isConnected && !typing(opened)) opened.close(); // out of the way of the next question, unless they are writing
  opened = null;
  if (!p) return;
  const already = document.querySelector(p.what === 'ask' ? 'dialog.asking' : 'dialog.linking');
  if (typing(already)) return;
  already?.close();
  opened = p.what === 'ask' ? askSheet('end') : linkSheet(p.link);
}

function sheet(title, build, className = '', quiet = false) {
  const d = h('dialog', { className, 'aria-label': title, onclose: () => d.remove() }), head = h('h1', { tabIndex: -1 }, title);
  d.append(h('header', {}, head, h('button', { className: 'plain', type: 'button', onclick: () => d.close() }, 'Close')), build(d));
  document.body.append(d); d.showModal(); ((!quiet && d.querySelector('input,textarea')) || head).focus();
  return d;
}
function form(d, button, send, ...kids) {
  const err = h('p', { className: 'err', role: 'alert' }), go = h('button', {}, button);
  return h('form', { className: 'stack', onsubmit: async e => { e.preventDefault(); go.disabled = true; err.textContent = ''; try { await send(); } catch (x) { err.textContent = x.message; go.disabled = false; } } }, ...kids, err, go);
}
function nameSheet() {
  sheet('Change name', d => { const i = h('input', { id: 'newname', maxLength: 24, value: me.name, autocomplete: 'off' });
    return form(d, 'Save name', async () => { me = await api(base + '/name', { name: i.value }); drawWho(); d.close(); }, h('label', { for: 'newname' }, 'Your name'), i); });
}
function askSheet(first) {
  const asked = typeof first === 'string'; // opened by a slide, not by a tap
  return sheet('Ask a question', d => {
    let when = asked ? first : 'now';
    const text = h('textarea', { id: 'q', rows: 5, maxLength: 280 });
    const pick = (v, label) => h('button', { type: 'button', className: 'pick', 'aria-pressed': String(v === when), onclick: e => { when = v; for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, label);
    return form(d, 'Send question', async () => {
      await api(base + '/ask', { text: text.value, when });
      d.lastChild.replaceWith(h('div', { className: 'stack' }, h('p', { role: 'status' }, 'Your question has gone to the presenter.'), h('button', { onclick: () => d.close() }, 'Done')));
    }, h('label', { for: 'q' }, 'Your question'), text, h('strong', {}, 'When should it be answered?'), h('div', { className: 'pair' }, pick('now', 'Now'), pick('end', 'At the end')),
      h('p', { className: 'grey' }, `The presenter sees your question with your name, ${me.name}. Questions for the end may also be shown on the screen, without your name.`));
  }, 'asking', asked);
}
function linkSheet(flash) {
  const d = sheet('Links', () => h('div', { className: 'links' }, state.links.length ? state.links.map((l, i) => h('a', { className: 'link' + (i + 1 === flash ? ' flash' : ''), href: l.url, target: '_blank', rel: 'noopener noreferrer' }, h('b', {}, l.name), h('span', { className: 'grey small' }, l.url.replace(/^https?:\/\/|\/$/g, '')))) : h('p', { className: 'grey' }, 'The presenter has not added any links.'), credit()), 'linking');
  d.querySelector('.flash')?.scrollIntoView({ block: 'center' });
  return d;
}

try {
  const info = await api(base);
  if (info.title) document.title = info.title;
  if (info.joined) { me = { name: '', colour: '#fff', answers: {} }; start(); } else join(info);
} catch (x) { x.status ? ended(x.message) : (ended(x.message), setTimeout(() => location.reload(), 4000)); }
