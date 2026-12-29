let inboxVersion = 0;
function topBar() {
  $('#bar').innerHTML = `${logo}<div class="row nav-end">
 <span id="live" role="status">Connecting…</span>
 <div class="bell"><button class="square" data-act="inbox" aria-label="Notifications" aria-expanded="false" aria-controls="inbox">${icon('bell', 21)}<span id="badge" hidden></span></button>
 <section class="panel" id="inbox" hidden aria-label="Notifications"></section></div>
 <span class="account row">${avatar(me)}<strong>${esc(me.name)}</strong></span>
 <button data-act="logout" class="square" aria-label="Sign out" title="Sign out">${icon('log-out')}</button>
 </div>`;
}
async function refreshInbox() {
  const version = ++inboxVersion;
  const { notifications, unreadCount } = await api('notifications');
  if (version !== inboxVersion) return;
  $('#badge').hidden = !unreadCount;
  $('#badge').textContent = unreadCount;
  $('#inbox').innerHTML =
    `<div class="row spread"><h3>Notifications</h3><button data-act="readAll" ${unreadCount ? '' : 'disabled'}>Mark all read</button></div>
 ${notifications.map((n) => `<button class="notification ${n.is_read ? '' : 'fresh'}" data-act="read" data-id="${n.id}" data-project="${n.project_id}" data-task="${n.task_id || ''}">${esc(n.message)}<small>${stamp(n.created_at)}</small></button>`).join('') || '<p class="muted">Team updates will appear here.</p>'}`;
}
function inbox(open) {
  $('#inbox').hidden = !open;
  $('[data-act=inbox]').setAttribute('aria-expanded', String(open));
}
actions.inbox = () => inbox($('#inbox').hidden);
actions.readAll = async () => {
  await api('notifications/read-all', 'PATCH', {});
  await refreshInbox();
};
actions.read = async (id, b) => {
  await api('notifications/' + id + '/read', 'PATCH', {});
  const { project, task } = b.dataset;
  location.assign('/board.html?id=' + project + (task ? '&task=' + task : ''));
};
document.addEventListener('click', (e) => {
  if ($('#inbox') && !e.target.closest('.bell')) inbox(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#inbox')) inbox(false);
});
function connect(refresh, projectId, onEvent) {
  const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
  const status = (text) => ($('#live').textContent = text);
  const reload = () => refresh().catch(report);
  const updateNotes = () => refreshInbox().catch(report);
  socket.on('connect', () => {
    updateNotes();
    if (projectId) {
      socket.timeout(5000).emit('project:join', { projectId }, (err, result) => {
        status(!err && result.ok ? 'Live' : 'Offline');
        reload();
      });
    } else {
      status('Live');
      reload();
    }
  });
  socket.on('connect_error', (error) => {
    status('Offline');
    if (error.message === 'Sign in required') location.replace('/login.html');
  });
  socket.on('disconnect', (reason) => {
    status('Reconnecting…');
    if (reason === 'io server disconnect') location.replace('/login.html');
  });
  socket.on('notification:new', (note) => {
    updateNotes();
    if (!modal.open) toast(note.message);
  });
  socket.on('notification:read', updateNotes);
  if (!projectId) socket.on('dashboard:changed', reload);
  else {
    socket.on('project:deleted', () => location.replace('/'));
    for (const name of [
      'task:created',
      'task:updated',
      'task:deleted',
      'comment:added',
      'member:added',
    ]) {
      socket.on(name, (data) => {
        if (data.projectId !== projectId) return;
        onEvent(name, data).catch(report);
        if (name === 'task:deleted') updateNotes();
      });
    }
  }
}
async function start(refresh, projectId, onEvent) {
  try {
    me = (await api('auth/me')).user;
    topBar();
    await Promise.all([refreshInbox(), refresh()]);
    connect(refresh, projectId, onEvent);
  } catch (err) {
    if (err.status === 401) {
      location.replace(
        '/login.html?next=' + encodeURIComponent(location.pathname + location.search),
      );
      return;
    }
    main.innerHTML = `<div class="empty stack">${esc(err.message)}<a href="/" class="btn secondary">Return to dashboard</a></div>`;
  }
}
