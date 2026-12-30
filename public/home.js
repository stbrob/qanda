import { $, credit, h } from '/common.js';
const input = h('input', { id: 'code', autocapitalize: 'none', autocomplete: 'off', spellcheck: false, maxLength: 6 });
$('app').className = 'phone';
$('app').append(h('form', { className: 'mid stack', onsubmit: e => { e.preventDefault(); const c = input.value.trim().toLowerCase(); if (c) location.href = '/' + encodeURIComponent(c); } },
  h('h1', {}, 'Join a session'), h('label', { for: 'code' }, 'Six character code'), input, h('button', {}, 'Continue'), credit()));
