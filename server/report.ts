import type { QuestionDef, Session, Value } from './store.ts';

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// A leading = + - @ would run as a formula in Excel, so it gets a quote in front.
const cell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
const csv = (rows: unknown[][]) => '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
const iso = (t: number) => new Date(t).toISOString();
function answerText(d: QuestionDef | undefined, v: Value) {
  if (!d || d.type === 'open') return v;
  if (d.type === 'rank') return (v as number[]).map((x, i) => `${i + 1}. ${d.opts[x]}`).join('; ');
  const o = d.opts[v as number];
  return d.type === 'pulse' ? o : d.type === 'stars' ? `${Number(v) + 1} of 5: ${o}` : `${'ABCD'[v as number]}: ${o}`;
}
const NAMES: Record<string, string> = { join: 'Joined', name: 'Changed name', answer: 'Answer', ask: 'Question for presenter' };

async function rows(s: Session) {
  const { events, intact } = await s.history();
  const names = new Map<number, string>();
  const questions = new Map<string, any>(events.filter(e => e.k === 'question').map(e => [e.id, e.def]));
  const out = events.filter(e => NAMES[e.k]).map(e => {
    if (e.k === 'join' || e.k === 'name') names.set(e.p, e.name);
    const d = questions.get(e.q);
    const value = e.k === 'answer' ? answerText(d, e.v) : e.k === 'ask' ? e.text : e.name;
    return { e, kind: NAMES[e.k], name: names.get(e.p) ?? '', question: d?.text ?? (e.k === 'ask' ? (e.when === 'now' ? 'Now' : 'At the end') : ''), value };
  });
  return { out, intact, cleared: events.find(e => e.k === 'cleared') };
}

export async function dataCsv(s: Session) {
  const { out } = await rows(s);
  return csv([['Time (UTC)', 'Type', 'Person', 'Name', 'Question', 'Answer number', 'Submitted'],
    ...out.map(r => [iso(r.e.t), r.kind, r.e.p, r.name, r.question, r.e.k === 'answer' ? r.e.slot + 1 : '', r.value])]);
}

export async function incidentCsv(s: Session) {
  const { out, intact, cleared } = await rows(s);
  return csv([['Time (UTC)', 'Type', 'Person', 'Name', 'Question', 'Submitted', 'IP address', 'Source port', 'Device ID', 'Browser'],
    ...out.map(r => [iso(r.e.t), r.kind, r.e.p, r.name, r.question, r.value, r.e.ip, r.e.port, r.e.dev, r.e.ua]),
    [], ...(cleared ? [[`Cleared by the presenter at ${iso(cleared.t)}: ${cleared.people} people and everything they sent were deleted`]] : []), [intact ? 'Log check: every record matches its seal' : 'Log check: FAILED, records have been altered']]);
}

export async function reportHtml(s: Session) {
  const { out } = await rows(s);
  const bars = (list: [string, number][], total: number) => {
    const top = Math.max(1, ...list.map(x => x[1]));
    return `<table class="b">${list.map(([l, n]) => `<tr><td>${esc(l)}</td><td class="w"><div style="width:${(n / top * 100).toFixed(1)}%"></div></td><td>${n}${total ? ` (${Math.round(n / total * 100)}%)` : ''}</td></tr>`).join('')}</table>`;
  };
  const qs = [...s.questions.values()].filter(q => q.answers.size).map(q => {
    const r = s.results(q);
    const body = r.places ? `<p>Average place, where 1 is most important.</p><table>${r.places.map(([i, avg]) => `<tr><td>${esc(q.opts[i])}</td><td>${avg.toFixed(1)}</td></tr>`).join('')}</table>`
      : r.counts ? (q.type === 'stars' ? `<p>Average ${(r.counts.reduce((t, n, i) => t + n * (i + 1), 0) / q.answers.size).toFixed(1)} out of 5.</p>` : '') + (q.type === 'pulse' ? `<p>Target: ${q.goal}% thumbs up.</p>` : '') +
        bars(q.opts.map((_, i) => [String(answerText(q, i)), r.counts![i]]), q.answers.size)
      : bars(r.words!.slice(0, 20), 0);
    return `<h2>${esc(q.text)}</h2><p>${q.answers.size} of ${s.people.size} people answered</p>${body}`;
  }).join('') || '<p>No answers were submitted.</p>';
  const asks = s.asks.map(a => `<tr><td>${a.when === 'now' ? 'Now' : 'End'}</td><td>${esc(a.name)}</td><td>${esc(a.text)}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(s.cfg.title || s.code)}</title>
<style>body{font:16px/1.5 Barlow,"DIN Alternate",sans-serif;max-width:900px;margin:40px auto;padding:0 20px;color:#14181f}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:6px 10px 6px 0;border-bottom:1px solid #d9dee5;vertical-align:top;overflow-wrap:anywhere}.b td{border:0}.b td:first-child{width:30%}.b .w{width:50%;border-left:2px solid #14181f;padding:4px 0}.b .w div{background:#0057b7;height:22px}.b td:last-child{padding-left:10px}h2{margin-top:36px}</style>
<h1>${esc(s.cfg.title || 'Session ' + s.code)}</h1><p>Started ${iso(s.started).replace('T', ' ').slice(0, 16)} UTC. ${s.people.size} people joined.</p>${qs}
<h2>Questions for the presenter</h2>${asks ? `<table><tr><th>When</th><th>Name</th><th>Question</th></tr>${asks}</table>` : '<p>None.</p>'}
<h2>Every submission</h2><table><tr><th>Time (UTC)</th><th>Name</th><th>Type</th><th>Question</th><th>Submitted</th></tr>${out.map(r => `<tr><td>${iso(r.e.t).slice(11, 19)}</td><td>${esc(r.name)}</td><td>${r.kind}</td><td>${esc(r.question)}</td><td>${esc(r.value)}</td></tr>`).join('')}</table></html>`;
}
