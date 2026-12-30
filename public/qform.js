// The question editor, shared by the PowerPoint plugin and the presenter's phone.
import { h } from '/common.js';
const LIKERT = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'], UNDERSTAND = 'We understand';
const TYPES = [['open', 'Open text'], ['two', '2 choices'], ['four', '4 choices'], ['rank', 'Rank'], ['stars', '5 stars'], ['pulse', 'Pulse']];
const START = { two: ['Yes', 'No'], four: ['', '', '', ''], rank: Array(8).fill(''), stars: LIKERT };
let n = 0;

export function questionForm(d = {}) {
  let type = d.type ?? 'two';
  const id = 'q' + ++n, text = h('input', { id, maxLength: 200, autocomplete: 'off', value: d.text ?? '' });
  const sets = Object.fromEntries(Object.entries(START).map(([t, start]) => [t, start.map((v, i) => h('input', { maxLength: t === 'stars' ? 30 : 80, autocomplete: 'off', value: (d.type === t ? d.opts?.[i] : undefined) ?? (d.type === t && t === 'rank' ? '' : v) }))]));
  const many = h('input', { type: 'checkbox', checked: d.max > 1, onchange: () => layout() }), max = h('input', { type: 'number', min: 2, max: 10, value: d.max > 1 ? d.max : 3, className: 'num', 'aria-label': 'Most answers per person' });
  const goal = h('input', { type: 'number', min: 1, max: 100, value: d.goal ?? 80, className: 'num' });
  const secs = h('input', { type: 'number', min: 0, max: 600, value: d.secs ?? 15, className: 'num' });
  const types = h('div', { className: 'three' }), area = h('div', { className: 'stack' });
  const fields = (names, set) => h('div', { className: 'opts' }, set.map((o, i) => h('label', { className: 'lab' }, h('span', {}, names[i]), o)));
  function layout() {
    types.replaceChildren(...TYPES.map(([t, l]) => h('button', { type: 'button', className: 'pick', 'aria-pressed': String(type === t), onclick: () => {
      if (t === 'pulse' && !text.value.trim()) text.value = UNDERSTAND; else if (type === 'pulse' && t !== 'pulse' && text.value === UNDERSTAND) text.value = '';
      type = t; layout();
    } }, l)));
    max.hidden = !many.checked;
    area.replaceChildren(...({
      open: () => [h('div', { className: 'lab' }, h('label', { className: 'check' }, many, 'Allow more than one answer per person'), max)],
      two: () => [fields('AB', sets.two)], four: () => [fields('ABCD', sets.four)],
      rank: () => [h('p', { className: 'grey' }, 'Two to eight items. Leave the rest empty.'), fields('12345678', sets.rank)],
      stars: () => [h('p', { className: 'grey' }, 'The label under each star.'), fields(['1 ★', '2 ★', '3 ★', '4 ★', '5 ★'], sets.stars)],
      pulse: () => [h('label', { className: 'lab' }, 'Move on when this many give a thumbs up (%)', goal)],
    })[type]());
  }
  layout();
  return {
    el: h('div', { className: 'stack' }, types, h('label', { for: id }, 'Question'), text, area,
      h('label', { className: 'lab' }, 'Time to answer (seconds)', secs), h('p', { className: 'grey small' }, 'When time is up, answers close and the results appear. Use 0 for no limit.')),
    get type() { return type; },
    value() {
      let opts = (sets[type] ?? []).map(o => o.value.trim());
      if (!text.value.trim()) throw new Error('Type the question first.');
      if (type === 'rank') { opts = opts.filter(Boolean); if (opts.length < 2) throw new Error('Add at least two items to rank.'); }
      if (opts.some(o => !o)) throw new Error(type === 'stars' ? 'Fill in every label.' : 'Fill in every choice.');
      const time = secs.value.trim() === '' ? 15 : Math.max(0, Math.min(600, Math.round(Number(secs.value)) || 0));
      return { type, text: text.value.trim(), opts, secs: time, max: type === 'open' && many.checked ? Math.max(2, Math.min(10, Number(max.value) || 2)) : 1, ...(type === 'pulse' ? { goal: Math.max(1, Math.min(100, Math.round(Number(goal.value)) || 80)) } : {}) };
    },
    clear() { text.value = type === 'pulse' ? UNDERSTAND : ''; secs.value = 15; for (const t in sets) sets[t].forEach((o, i) => { o.value = START[t][i]; }); },
  };
}
