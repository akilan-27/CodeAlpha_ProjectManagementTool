import { test, before, after } from 'node:test';
import { numberId, textField } from '../server/middleware/errorHandler.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { io as connect } from 'socket.io-client';
import bcrypt from 'bcryptjs';
import { openDatabase } from '../server/db/database.js';
import { seed, demoPassword } from '../server/db/seed.js';
import { createApp } from '../server/app.js';

const dir = mkdtempSync(join(tmpdir(), 'waypoint-test-'));
const file = join(dir, 'boards.sqlite');
let db, app, base;
before(async () => {
  process.env.NODE_ENV = 'test';
  db = openDatabase(file);
  seed(db);
  app = createApp(db);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  base = 'http://127.0.0.1:' + app.server.address().port;
});
after(async () => {
  if (app) await app.io.close();
  rmSync(dir, { recursive: true, force: true });
});
function client() {
  let cookie = '';
  async function request(path, method = 'GET', body, status = 200) {
    const res = await fetch(base + '/api/' + path, {
      method,
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status, status, `${method} ${path} ${JSON.stringify(data)}`);
    const set = res.headers.get('set-cookie');
    if (set) {
      assert.match(set, /HttpOnly/i);
      assert.match(set, /SameSite=Lax/i);
      cookie = set.split(';')[0];
    }
    return data;
  }
  request.cookie = () => cookie;
  request.login = async (name) =>
    (await request('auth/login', 'POST', { email: name + '@example.com', password: demoPassword }))
      .user;
  return request;
}
function socket(t, cookie) {
  const s = connect(base, {
    transports: ['websocket'],
    forceNew: true,
    autoConnect: false,
    reconnection: false,
    extraHeaders: { Cookie: cookie, Origin: base },
  });
  t.after(() => s.disconnect());
  return s;
}
async function live(t, client) {
  const s = socket(t, client.cookie());
  const ready = once(s, 'connect', { signal: AbortSignal.timeout(3500) });
  s.connect();
  await ready;
  return s;
}
const event = (s, name) =>
  once(s, name, { signal: AbortSignal.timeout(4000) }).then((args) => args[0]);
const joinRoom = (s, projectId) => s.timeout(3000).emitWithAck('project:join', { projectId });
test('schema on disk, repeatable seed, four stages and password hashing', () => {
  assert.ok(existsSync(file));
  assert.deepEqual(seed(db), { users: 3, projects: 2, tasks: 9, comments: 6, notifications: 3 });
  assert.equal(db.prepare('SELECT count(DISTINCT status) FROM tasks').pluck().get(), 4);
  const hash = db
    .prepare('SELECT password_hash FROM users WHERE email=?')
    .pluck()
    .get('maya@example.com');
  assert.ok(bcrypt.getRounds(hash) >= 10 && bcrypt.compareSync(demoPassword, hash));
});
test('all HTML pages and their local assets are served', async () => {
  const assets = new Set(['/', '/icons.svg', '/sans.woff2']);
  for (const page of ['index', 'board', 'register', 'login']) {
    const res = await fetch(base + '/' + page + '.html');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-security-policy'), /connect-src/);
    const html = await res.text();
    assert.match(html, /<main/);
    for (const [, path] of html.matchAll(/(?:src|href)="(\/[^"#]+)"/g)) assets.add(path);
  }
  for (const path of assets) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.ok((await res.arrayBuffer()).byteLength > 0);
  }
  assert.equal((await fetch(base + '/.env')).status, 404);
});
test('registration, login, logout, blocked duplicate and revoked JWT', async () => {
  const c = client();
  const data = { name: 'Reader', email: 'reader@example.com', password: demoPassword };
  await c('auth/register', 'POST', { ...data, password: 'short' }, 400);
  const { user } = await c('auth/register', 'POST', data, 201);
  assert.ok(!('password_hash' in user));
  assert.equal((await c('auth/me')).user.id, user.id);
  await c('auth/register', 'POST', data, 409);
  const old = c.cookie();
  await c('auth/logout', 'POST', {});
  assert.equal((await fetch(base + '/api/auth/me', { headers: { Cookie: old } })).status, 401);
  await c('auth/login', 'POST', { ...data, password: 'wrong-entry' }, 401);
  assert.equal((await c.login('reader')).id, user.id);
  assert.deepEqual((await c('projects')).projects, []);
});
test('guest and cross-origin requests are blocked', async (t) => {
  const guest = client();
  for (const path of ['auth/me', 'projects', 'projects/1', 'tasks/1/comments', 'notifications'])
    await guest(path, 'GET', undefined, 401);
  await guest('projects', 'POST', { name: 'private' }, 401);
  const res = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { Origin: 'https://example.org', 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(res.status, 403);
  const s = socket(t, '');
  const error = event(s, 'connect_error');
  s.connect();
  assert.match((await error).message, /Sign in/);
});
test('project summaries, membership, assignees and task counts', async () => {
  const c = client();
  await c.login('maya');
  const { projects } = await c('projects');
  assert.equal(projects.length, 1);
  const p = projects[0];
  assert.equal(p.total, 5);
  assert.equal(p.done, 1);
  assert.equal(p.memberCount, 3);
  const { project } = await c('projects/' + p.id);
  assert.equal(project.members.length, 3);
  assert.ok(project.tasks.some((t) => t.commentCount === 2 && t.assigneeName));
});
test('non-members get 403 on all private board operations', async () => {
  const c = client();
  await c.login('reader');
  for (const [path, method] of [
    ['projects/1', 'GET'],
    ['projects/1', 'DELETE'],
    ['projects/1/members', 'POST'],
    ['projects/1/tasks', 'POST'],
    ['tasks/1', 'PATCH'],
    ['tasks/1', 'DELETE'],
    ['tasks/1/comments', 'GET'],
    ['tasks/1/comments', 'POST'],
  ]) {
    await c(path, method, method === 'GET' ? undefined : {}, 403);
  }
});
test('invalid assignments, date validation, task updates and stale edit protection', async () => {
  const c = client();
  await c.login('arun');
  const path = 'projects/2/tasks';
  await c(path, 'POST', { title: 'Secret', assigneeId: 1 }, 400);
  await c(path, 'POST', { title: 'Plan', dueDate: '2027-02-30' }, 400);
  await c(path, 'POST', { title: 'Plan', status: 'unknown' }, 400);
  const { task } = await c(path, 'POST', { title: 'Plan' }, 201);
  const id = 'tasks/' + task.id;
  const { task: changed } = await c(id, 'PATCH', {
    title: 'Design',
    priority: 'high',
    position: 77,
    description: 'Version two',
    dueDate: '2027-01-11',
    version: 1,
  });
  assert.equal(changed.version, 2);
  assert.equal(changed.position, 77);
  assert.equal(changed.due_date, '2027-01-11');
  await c(id, 'PATCH', { title: 'Stale', version: 1 }, 409);
  await c(id, 'DELETE', { version: 1 }, 409);
  await c(id, 'DELETE', { version: 2 });
  await c(id + '/comments', 'GET', undefined, 404);
});
test(
  'live room authorization, invite, assignment, move, comment, delete and owner permissions',
  { timeout: 18000 },
  async (t) => {
    const a = client(),
      b = client(),
      outsider = client();
    const owner = await a.login('reader'),
      member = await b.login('nila');
    await outsider.login('maya');
    const { project } = await a('projects', 'POST', { name: 'New sprint' }, 201);
    const path = 'projects/' + project.id;
    const first = await live(t, a),
      second = await live(t, b),
      third = await live(t, outsider);
    assert.ok((await joinRoom(first, project.id)).ok);
    assert.equal((await joinRoom(second, project.id)).ok, false);
    assert.equal((await joinRoom(third, project.id)).ok, false);
    const leaks = [];
    third.onAny((name, data) => leaks.push(name));
    const invite = event(second, 'notification:new'),
      added = event(first, 'member:added');
    await a(path + '/members', 'POST', { email: member.email }, 201);
    assert.equal((await invite).type, 'project_invite');
    assert.equal((await added).userId, member.id);
    await a(path + '/members', 'POST', { email: member.email }, 409);
    assert.ok((await joinRoom(second, project.id)).ok);
    await b(path, 'DELETE', {}, 403);
    const created = event(second, 'task:created'),
      assigned = event(second, 'notification:new');
    const { task } = await a(
      path + '/tasks',
      'POST',
      { title: 'Deploy', assigneeId: member.id },
      201,
    );
    assert.equal((await created).taskId, task.id);
    const note = await assigned;
    assert.equal(note.type, 'task_assigned');
    assert.equal(note.user_id, member.id);
    assert.equal(note.task_id, task.id);
    const taskPath = 'tasks/' + task.id;
    const updated = event(first, 'task:updated'),
      moved = event(first, 'notification:new');
    await b(taskPath, 'PATCH', { status: 'in_progress', position: 3 });
    assert.equal((await updated).taskId, task.id);
    assert.equal((await moved).type, 'task_moved');
    assert.equal((await a(path)).project.tasks[0].status, 'in_progress');
    const replied = event(second, 'comment:added'),
      notice = event(second, 'notification:new');
    const { comment } = await a(
      taskPath + '/comments',
      'POST',
      { content: 'Ready for review?' },
      201,
    );
    assert.equal((await replied).commentId, comment.id);
    assert.equal((await notice).type, 'task_comment');
    const comments = (await b(taskPath + '/comments')).comments;
    assert.equal(comments[0].name, owner.name);
    assert.equal(comments[0].content, 'Ready for review?');
    const inbox = await b('notifications');
    assert.ok(inbox.notifications.some((n) => n.id === note.id));
    await a('notifications/' + note.id + '/read', 'PATCH', {}, 404);
    assert.equal(
      (await b('notifications/' + note.id + '/read', 'PATCH', {})).unreadCount,
      inbox.unreadCount - 1,
    );
    await b('notifications/read-all', 'PATCH', {});
    assert.equal((await b('notifications')).unreadCount, 0);
    const cleared = event(second, 'notification:removed');
    const removed = event(first, 'task:deleted');
    await b(taskPath, 'DELETE');
    assert.equal((await removed).taskId, task.id);
    await cleared;
    assert.ok(!(await b('notifications')).notifications.some((n) => n.task_id === task.id));
    const deleted = event(second, 'notification:removed');
    assert.equal((await a(path)).project.tasks.length, 0);
    await a(path, 'DELETE');
    await deleted;
    await b(path, 'GET', undefined, 404);
    await joinRoom(third, project.id);
    assert.deepEqual(leaks, []);
    assert.deepEqual(db.pragma('foreign_key_check'), []);
  },
);
test('a member can invite another user and only owners can delete the project', async () => {
  const a = client(),
    b = client(),
    c = client();
  await a.login('reader');
  const member = await b.login('maya');
  const next = await c.login('arun');
  const { project } = await a('projects', 'POST', { name: 'Second group' }, 201);
  const path = 'projects/' + project.id;
  await a(path + '/members', 'POST', { email: member.email }, 201);
  await b(path + '/members', 'POST', { email: next.email }, 201);
  assert.equal((await c(path)).project.members.length, 3);
  await c(path, 'DELETE', {}, 403);
  await a(path, 'DELETE');
});
test('logout disconnects the active socket and blocks a revoked session', async (t) => {
  const c = client();
  await c.login('reader');
  const token = c.cookie();
  const s = await live(t, c);
  const gone = event(s, 'disconnect');
  await c('auth/logout', 'POST', {});
  assert.equal(await gone, 'io server disconnect');
  const revoked = socket(t, token);
  const error = event(revoked, 'connect_error');
  revoked.connect();
  assert.match((await error).message, /Sign in/);
});

test('reject ambiguous IDs and malformed optional text without losing omitted defaults', () => {
  for (const value of ['1e1', '0x10', '1.0', [1], true, {}, 0, -1]) {
    assert.throws(() => numberId(value), { status: 400 });
  }
  assert.equal(numberId('12'), 12);
  assert.equal(textField(undefined, 'Note', 80, 0), '');
  assert.equal(textField('  ok  ', 'Note', 80, 0), 'ok');
  for (const value of [[], {}, false, 0, null]) {
    assert.throws(() => textField(value, 'Note', 80, 0), { status: 400 });
  }
});
