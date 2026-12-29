'use strict';
const $ = (s) => document.querySelector(s);
const main = $('main'),
  modal = $('dialog'),
  page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const icon = (name, size = 19) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24"><use href="/icons.svg#${name}"/></svg>`;
const logo = `<a class="row logo" href="/">${icon('waypoints', 30)}Waypoint</a>`;
let me = null,
  timer;
const initials = (name) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => Array.from(x)[0])
    .join('')
    .toUpperCase();
function avatar(u) {
  return `<svg aria-label="${esc(u.name)}" role="img" class="avatar" viewBox="0 0 40 40"><title>${esc(u.name)}</title><circle cx="20" cy="20" r="20" fill="${esc(u.avatarColor || '#00785e')}"/><text x="20" y="25" text-anchor="middle" fill="white">${esc(initials(u.name))}</text></svg>`;
}
function team(users) {
  return `<span class="faces">${users.slice(0, 5).map(avatar).join('')}${users.length > 5 ? '+' + (users.length - 5) : ''}</span>`;
}
function progress(done, total) {
  return `<div class="row progress"><progress aria-label="Task progress" max="${total || 1}" value="${done}"></progress>${done} / ${total} done</div>`;
}
const stamp = (s) =>
  new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
async function api(path, method = 'GET', data) {
  const res = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(result.error || 'Request failed.'), { status: res.status });
  return result;
}
function toast(message) {
  clearTimeout(timer);
  if (modal.open) $('#toast').textContent = '';
  const box = modal.open ? $('#dialog-message') : $('#toast');
  box.textContent = message;
  timer = setTimeout(() => (box.textContent = ''), 4200);
}
function show(title, body) {
  modal.innerHTML = `<div class="row spread"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="square" data-act="close" aria-label="Close">${icon('x')}</button></div>${body}<div id="dialog-message" role="alert"></div>`;
  if (!modal.open) modal.showModal();
}
function report(err) {
  if (err.status === 401 && me) location.replace('/login.html');
  else toast(err.message);
}
const actions = {
  close: () => modal.close(),
  logout: async () => {
    await api('auth/logout', 'POST', {});
    location.replace('/login.html');
  },
};
const forms = {};
async function run(button, work) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    await work();
  } catch (err) {
    report(err);
  } finally {
    if (button) button.disabled = false;
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  e.preventDefault();
  run(b, () => actions[b.dataset.act](b.dataset.id, b));
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  run(e.submitter, () => forms[form.dataset.form](Object.fromEntries(new FormData(form)), form));
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
