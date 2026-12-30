import { $, api, average, bars, face, h, live, pulse, seconds } from '/common.js';
import { questionForm } from '/qform.js';
const app = $('app'), [code, key] = location.hash.slice(1).split('.');
let s, tab = 'now', skew = 0, error = '';
app.className = 'phone';
const stop = msg => app.replaceChildren(h('div', { className: 'mid stack wait' }, h('h1', {}, msg)));

const clock = h('div', { className: 'clock' }), box = h('div', { className: 'box stack' }), tabs = h('div', { className: 'tabs' }), list = h('div');
async function act(data) { try { await api(`/api/p/${code}/do`, data); error = ''; } catch (x) { error = x.message; } drawBox(); }

const mmss = ms => { const t = Math.floor(Math.abs(ms) / 1000); return (ms < 0 ? '+' : '') + String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
function drawClock() {
  const t = s.timer, qa = t?.phase === 'qa', total = (qa ? s.qaMin : s.talkMin) * 60_000, left = t ? total - (Date.now() + skew - t.at) : total, over = !!t && left < 0;
  clock.classList.toggle('over', over);
  const next = !t ? ['Start timer', 'talk'] : qa ? ['Reset timer', null] : ['Start Q&A', 'qa'];
  if (!clock.firstChild) clock.append(h('div', {}, h('span'), h('span')), h('div', { className: 'time', role: 'timer' }), h('div', { className: 'track' }, h('i')), h('button'));
  const [head, time, track, button] = clock.children;
  head.children[0].textContent = (qa ? 'Q&A' : 'Presentation') + (over ? ': over time' : '');
  head.children[1].textContent = qa ? '' : `Then ${s.qaMin} min Q&A`;
  time.textContent = mmss(over ? left : left + 999);
  track.firstChild.style.width = Math.max(0, Math.min(100, 100 - left / (total || 1) * 100)) + '%';
  button.textContent = next[0];
  button.onclick = () => act({ do: 'timer', phase: next[1] });
}
function results(q) {
  const r = q.results;
  if (q.type === 'pulse') { const p = pulse(q, s.joined); return [h('div', { className: 'pulse' }, face(p.met), h('div', {}, h('strong', {}, p.say), h('p', { className: 'grey' }, `${p.pct}% thumbs up, target ${q.goal}%`), h('p', { className: 'grey' }, `${p.up} up, ${p.down} down`)))]; }
  if (r.places) return r.places.length ? [h('p', { className: 'small grey' }, 'Average place, 1 is most important'), ...bars(r.places.map(([i, avg]) => ({ label: q.opts[i], n: q.opts.length + 1 - avg, note: avg.toFixed(1) })))] : [];
  if (q.type === 'stars') return [h('p', {}, `Average ${average(r.counts)} out of 5`), ...bars(r.counts.map((n, i) => ({ label: `${i + 1} ★ ${q.opts[i]}`, n })).reverse())];
  return bars(r.counts ? r.counts.map((n, i) => ({ label: `${'ABCD'[i]}: ${q.opts[i]}`, n })) : r.words.slice(0, 5).map(([label, n]) => ({ label, n })));
}
const left = h('p', { className: 'countdown', role: 'timer' });
function drawLeft() {
  const q = s.q, ms = (q?.left ?? 0) - (Date.now() + skew - s.now);
  left.hidden = !q?.open || q.left == null; left.textContent = ms > 0 ? `${seconds(ms)} ${ms > 99_000 ? 'min' : 'sec'} left` : 'Time’s up';
}
function drawBox() {
  const q = s.q, was = box.querySelector('details')?.open;
  const kids = [h('p', { className: 'grey' }, `${s.joined}${s.target ? ` of ${s.target}` : ''} joined`)];
  if (error) kids.push(h('p', { className: 'err', role: 'alert' }, error));
  if (q) {
    kids.push(h('h2', {}, q.text), h('p', { className: 'grey' }, `${q.answered} of ${s.joined} answered${q.open ? '' : '. Closed'}`), left);
    drawLeft();
    kids.push(...results(q));
    kids.push(h('div', { className: 'pair' },
      h('button', { className: 'yes', onclick: () => act({ do: 'reveal', q: q.id, on: !q.revealed }) }, q.revealed ? 'Hide results' : 'Show results'),
      h('button', { className: 'alt', onclick: () => act({ do: q.open ? 'close' : 'open', q: q.id }) }, q.open ? 'Close question' : 'Open again')));
    if (q.type === 'open' && (q.results.words.length || s.hidden.length)) kids.push(h('p', { className: 'small grey' }, 'Tap a word to hide it from the slide.'), h('div', { className: 'chips' },
      q.results.words.map(([w]) => h('button', { onclick: () => act({ do: 'word', q: q.id, word: w, on: true }) }, w)),
      s.hidden.map(w => h('button', { className: 'off', 'aria-label': `Show ${w} again`, onclick: () => act({ do: 'word', q: q.id, word: w, on: false }) }, w))));
  } else kids.push(h('p', {}, 'Questions open by themselves when you reach their slide.'));
  const others = s.questions.filter(x => !(x.id === q?.id && q.open));
  if (others.length) kids.push(h('details', { open: !!was }, h('summary', {}, 'Open a question by hand'), h('div', { className: 'stack' }, others.map(x => h('button', { className: 'alt', onclick: () => act({ do: 'open', q: x.id }) }, x.text)))));
  box.replaceChildren(...kids);
}
function drawAsks() {
  const open = w => s.asks.filter(a => a.when === w && !a.done).length;
  tabs.replaceChildren(...[['now', `Now (${open('now')})`], ['end', `End (${open('end')})`], ['adhoc', 'Ad hoc']].map(([k, l]) => h('button', { 'aria-pressed': String(tab === k), onclick: () => { tab = k; drawAsks(); } }, l)));
  if (tab === 'adhoc') return drawAdhoc();
  const items = s.asks.filter(a => a.when === tab).sort((a, b) => a.done - b.done || b.t - a.t), now = Date.now() + skew;
  const ago = t => { const m = Math.floor((now - t) / 60000); return m < 1 ? 'just now' : `${m} min ago`; };
  list.replaceChildren(tab === 'end' ? h('p', { className: 'grey small', style: { paddingTop: '14px' } }, 'If your deck has an end slide, it shows these until you tap Done.') : '', ...(items.length ? items.map(a => h('div', { className: 'ask' + (a.done ? ' done' : '') }, h('div', {}, h('p', {}, a.text), h('p', { className: 'grey small' }, `${a.name}, ${ago(a.t)}${a.off ? '. Not shown on the end slide (word filter)' : ''}`)),
    h('button', { className: 'alt', onclick: () => act({ do: 'done', id: a.id, on: !a.done }) }, a.done ? 'Undo' : 'Done'))) : [h('p', { className: 'grey', style: { padding: '20px 0' } }, tab === 'now' ? 'No questions for now.' : 'No questions for the end.')]));
}

// ---- ad hoc questions. The form is built once, so live updates never wipe what is being typed. ----
const form = (() => {
  const f = questionForm({ type: 'two' }), err = h('p', { className: 'err', role: 'alert' }), go = h('button', { className: 'yes' }), list = h('div');
  const add = async use => { try { await api(`/api/p/${code}/do`, { do: 'add', def: f.value(), use }); err.textContent = ''; f.clear(); } catch (x) { err.textContent = x.message; } };
  const root = h('div', { className: 'stack', style: { padding: '16px 0' } }, h('form', { className: 'stack', onsubmit: e => { e.preventDefault(); add(true); } }, f.el, err,
    h('div', { className: 'pair' }, go, h('button', { type: 'button', className: 'alt', onclick: () => add(false) }, 'Add to list'))), list);
  return { root, go, list };
})();
function drawAdhoc() {
  const a = s.adhoc, use = a.on ? 'Ask now' : 'Put on slide';
  if (list.firstChild !== form.root) list.replaceChildren(form.root);
  form.go.textContent = use;
  form.list.replaceChildren(h('p', { className: 'grey' }, a.on ? 'The ad hoc slide is on screen.' : 'The chosen question opens when you reach the ad hoc slide.'), ...a.list.map(x => {
    const chosen = x.id === a.chosen, live = s.q?.id === x.id && s.q.open;
    return h('div', { className: 'ask' }, h('div', {}, h('p', {}, x.text), h('p', { className: 'grey small' }, `${live ? 'Open now. ' : chosen ? 'On the slide. ' : ''}${x.answered} answered`)),
      !x.answered && !live ? h('button', { className: 'plain', 'aria-label': 'Remove ' + x.text, onclick: () => act({ do: 'drop', q: x.id }) }, 'Remove') : '',
      live || (chosen && !a.on) ? '' : h('button', { className: 'alt', onclick: () => act({ do: 'use', q: x.id }) }, use));
  }));
}

async function begin() {
  if (!code) return stop('Scan the presenter code in PowerPoint.');
  if (key) {
    try { await api('/api/p/login', { code, key }); } catch (x) { return stop(x.message); }
    history.replaceState(null, '', '/p#' + code); // keep the key out of the address bar and history
  }
  try { await api('/api/p/' + code); } catch (x) { if (x.status) return stop(x.message); }
  app.replaceChildren(clock, box, tabs, list);
  live(`/api/p/${code}/stream`, d => { s = d; skew = d.now - Date.now(); drawClock(); drawBox(); drawAsks(); }, () => stop('This session has ended'));
  setInterval(() => s && drawClock(), 500);
  setInterval(() => s && drawLeft(), 200);
  setInterval(() => s && drawAsks(), 30_000);
  // Keeps the timer on screen while presenting, where the browser allows it.
  const awake = () => document.visibilityState === 'visible' && navigator.wakeLock?.request('screen').catch(() => {});
  document.addEventListener('visibilitychange', awake); awake();
}
addEventListener('hashchange', () => location.reload());
begin();
