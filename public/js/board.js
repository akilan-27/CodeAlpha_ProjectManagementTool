const projectId = Number(params.get('id'));
const stages = { todo: 'To Do', in_progress: 'In Progress', review: 'In Review', done: 'Done' };
const priorities = { low: 'Low', medium: 'Medium', high: 'High' };
let board,
  version = 0,
  commentVersion = 0,
  openId = Number(params.get('task'));
let assignee = '',
  priority = '',
  search = '',
  moving = false;
const taskById = (id) => board.tasks.find((t) => t.id === Number(id));
const options = (items, current) =>
  Object.entries(items)
    .map(
      ([key, label]) =>
        `<option value="${esc(key)}" ${String(current) === key ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('');
const memberOptions = () => Object.fromEntries(board.members.map((u) => [u.id, u.name]));
function card(t) {
  const due = t.due_date ? new Date(t.due_date + 'T00:00:00') : null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return `<button class="task stack" draggable="true" data-act="task" data-id="${t.id}">
 <div class="row spread"><span class="priority p${Object.keys(priorities).indexOf(t.priority)}">${icon('flag', 13)}${priorities[t.priority]}</span><small>#${t.id}</small></div>
 <strong>${esc(t.title)}</strong>${t.description ? `<p>${esc(t.description)}</p>` : ''}
 <div class="row meta">${due ? `<span class="${due < today && t.status !== 'done' ? 'late' : ''}">${icon('calendar-days', 14)} ${due.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>` : ''}
 <span>${icon('message-square', 15)} ${t.commentCount}</span>
 <span class="assignee">${t.assignee_id ? avatar({ name: t.assigneeName, avatarColor: t.avatarColor }) : icon('user-round', 18)}</span></div></button>`;
}
function columns() {
  const tasks = board.tasks.filter(
    (t) =>
      (!assignee || String(t.assignee_id ?? 'none') === assignee) &&
      (!priority || t.priority === priority) &&
      (t.title + ' ' + t.description).toLowerCase().includes(search.toLowerCase()),
  );
  $('#columns').innerHTML = Object.entries(stages)
    .map(([key, label], i) => {
      const list = tasks.filter((t) => t.status === key);
      return `<section class="column s${i}" data-stage="${key}"><div class="row"><i></i><h3>${label}</h3><small>${list.length}</small>
   <button class="square" aria-label="Add task to ${label}" data-act="add" data-id="${key}">${icon('plus', 17)}</button></div>
   ${list.map(card).join('') || '<div class="drop">No tasks here</div>'}</section>`;
    })
    .join('');
}
function draw() {
  const typing = document.activeElement?.id === 'filter';
  const caret = typing ? $('#filter').selectionStart : 0;
  document.title = board.name + ' · Waypoint';
  main.innerHTML = `<a class="back row" href="/">${icon('arrow-left', 16)}All projects</a>
 <section class="top row spread wrap">
 <div><h1>${esc(board.name)}</h1>${progress(board.tasks.filter((t) => t.status === 'done').length, board.tasks.length)}</div>
 <div class="row wrap"><button class="faces-button" data-act="invite" aria-label="View members">${team(board.members)}</button>
 <button class="secondary" data-act="invite">${icon('user-plus', 17)}Invite member</button>
 <button class="primary" data-act="add" data-id="todo">${icon('plus')}New task</button></div></section>
 <div class="row wrap tools">
 <div class="search row">${icon('search', 18)}<input id="filter" type="search" aria-label="Search tasks" placeholder="Search tasks" value="${esc(search)}"></div>
 <select aria-label="Filter by assignee" id="assignee">${options({ '': 'All assignees', none: 'Unassigned', ...memberOptions() }, assignee)}</select>
 <select aria-label="Filter by priority" id="priority">${options({ '': 'All priorities', ...priorities }, priority)}</select>
 <button class="secondary" aria-pressed="${assignee === String(me.id)}" data-act="mine">My tasks</button></div>
 <div id="columns"></div>`;
  columns();
  $('#filter').oninput = (e) => {
    search = e.target.value;
    columns();
  };
  $('#assignee').onchange = (e) => {
    assignee = e.target.value;
    draw();
  };
  $('#priority').onchange = (e) => {
    priority = e.target.value;
    columns();
  };
  if (typing) {
    $('#filter').focus();
    $('#filter').setSelectionRange(caret, caret);
  }
}
async function refresh() {
  const generation = ++version;
  const data = await api('projects/' + projectId);
  if (generation !== version) return;
  board = data.project;
  draw();
  if (openId) {
    const t = taskById(openId);
    openId = 0;
    history.replaceState(null, '', '/board.html?id=' + projectId);
    if (t) await edit(t);
  }
}
function invite() {
  show(
    'Project team',
    `<div class="stack">${board.members.map((u) => `<div class="row">${avatar(u)}<b>${esc(u.name)}</b><small>${u.role}</small></div>`).join('')}
 <form class="stack" data-form="invite"><label>Registered email<input name="email" type="email" required maxlength="254"></label>
 <small>Adding an existing user gives them access to all tasks and discussions in this project.</small>
 <button class="primary">Add member</button></form></div>`,
  );
}
async function comments(id) {
  const generation = ++commentVersion;
  const data = await api('tasks/' + id + '/comments');
  const el = $('#discussion');
  if (!el || el.dataset.id !== String(id) || generation !== commentVersion) return;
  el.innerHTML =
    data.comments
      .map(
        (
          c,
        ) => `<div class="comment"><div class="row">${avatar(c)}<b>${esc(c.name)}</b><small>${stamp(c.created_at)}</small></div>
 <p class="copy">${esc(c.content)}</p></div>`,
      )
      .join('') || '<small>Start the discussion below.</small>';
}
async function edit(t = {}, stage = 'todo') {
  show(
    t.id ? 'Task #' + t.id : 'New task',
    `<form class="stack" data-form="task" data-id="${t.id || ''}" data-version="${t.version || ''}">
 <label>Task title<input name="title" value="${esc(t.title)}" maxlength="100" required></label>
 <label>Description<textarea name="description" maxlength="1500">${esc(t.description)}</textarea></label>
 <div class="pair"><label>Stage<select name="status">${options(stages, t.status || stage)}</select></label>
 <label>Priority<select name="priority">${options(priorities, t.priority || 'medium')}</select></label>
 <label>Assign to<select name="assigneeId"><option value="">Unassigned</option>${options(memberOptions(), t.assignee_id)}</select></label>
 <label>Due date<input type="date" name="dueDate" value="${esc(t.due_date)}"></label></div>
 <button class="primary">${t.id ? 'Save changes' : 'Create task'}</button>
 ${t.id ? '<button type="button" class="danger" data-act="remove">Delete task</button>' : ''}</form>
 ${
   t.id
     ? `<section class="discussion stack"><h3>Discussion</h3><div id="discussion" aria-live="polite" data-id="${t.id}"></div>
 <form class="row" data-form="reply" data-id="${t.id}"><input name="content" required maxlength="1000" placeholder="Write a comment…" aria-label="Comment"><button class="primary" aria-label="Send comment">${icon('send')}</button></form></section>`
     : ''
 }`,
  );
  if (t.id) await comments(t.id);
}
Object.assign(actions, {
  invite,
  task: (n) => edit(taskById(n)),
  add: (n) => edit({}, n),
  mine: () => {
    assignee = assignee === String(me.id) ? '' : String(me.id);
    draw();
  },
  remove: () => {
    const { id, version } = $('[data-form=task]').dataset;
    show(
      'Delete this task?',
      `<p>All comments on this task will also be deleted.</p><button class="danger" data-act="confirm" data-id="${id}" data-version="${version}">Delete permanently</button><button data-act="close">Cancel</button>`,
    );
  },
  confirm: async (id, b) => {
    await api('tasks/' + id, 'DELETE', { version: b.dataset.version });
    modal.close();
    await refresh();
    toast('Task deleted');
  },
});
Object.assign(forms, {
  invite: async (data) => {
    await api('projects/' + projectId + '/members', 'POST', data);
    modal.close();
    await refresh();
    toast('Member added');
  },
  task: async (data, form) => {
    const { id, version } = form.dataset;
    if (id) await api('tasks/' + id, 'PATCH', { ...data, version });
    else await api('projects/' + projectId + '/tasks', 'POST', data);
    modal.close();
    await refresh();
    toast(id ? 'Changes saved' : 'Task created');
  },
  reply: async (data, form) => {
    const id = form.dataset.id;
    await api('tasks/' + id + '/comments', 'POST', data);
    form.reset();
    await Promise.all([comments(id), refresh()]);
  },
});
// Keep the editor and unsent comments intact when a teammate changes the board.
async function onEvent(event, data) {
  await refresh();
  if (!modal.open || !data.taskId || $('#discussion')?.dataset.id !== String(data.taskId)) return;
  if (event === 'comment:added') await comments(data.taskId);
  if (event === 'task:deleted') {
    modal.close();
    toast('This task was deleted.');
  }
  if (event === 'task:updated') toast('Task updated. Reopen it to see the latest version.');
}
let dragging = null;
main.addEventListener('dragstart', (e) => {
  const card = e.target.closest('.task');
  if (!card || moving) return;
  dragging = taskById(card.dataset.id);
  e.dataTransfer.setData('text/plain', String(dragging.id));
  e.dataTransfer.effectAllowed = 'move';
});
function clearDrop() {
  document.querySelectorAll('.over').forEach((el) => el.classList.remove('over'));
}
main.addEventListener('dragover', (e) => {
  const column = e.target.closest('.column');
  if (!dragging || !column) return;
  e.preventDefault();
  clearDrop();
  column.classList.add('over');
});
main.addEventListener('dragend', () => {
  dragging = null;
  clearDrop();
});
main.addEventListener('drop', async (e) => {
  const column = e.target.closest('.column');
  if (!column || !dragging || moving) return;
  e.preventDefault();
  clearDrop();
  const task = dragging,
    status = column.dataset.stage;
  dragging = null;
  if (task.status === status) return;
  moving = true;
  const position =
    1 + Math.max(0, ...board.tasks.filter((t) => t.status === status).map((t) => t.position));
  const oldStatus = task.status;
  task.status = status;
  columns();
  try {
    await api('tasks/' + task.id, 'PATCH', { status, position, version: task.version });
  } catch (err) {
    task.status = oldStatus;
    columns();
    report(err);
  } finally {
    moving = false;
    await refresh().catch(report);
  }
});
start(refresh, projectId, onEvent);
