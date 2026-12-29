import { Server } from 'socket.io';
import cookieParser from 'cookie-parser';

export function attachSockets(server, db, auth, production) {
  const io = new Server(server, {
    maxHttpBufferSize: 8192,
    allowRequest(req, reply) {
      const expected = (production ? 'https' : 'http') + '://' + req.headers.host;
      reply(null, !req.headers.origin || req.headers.origin === expected);
    },
  });
  io.engine.use(cookieParser());
  io.use((socket, next) => {
    const session = auth.identify(socket.request);
    if (!session) return next(new Error('Sign in required'));
    socket.data = session;
    next();
  });
  const member = db.prepare('SELECT 1 FROM project_members WHERE project_id=? AND user_id=?');
  io.on('connection', (socket) => {
    const { user, jti, expires } = socket.data;
    socket.join('user:' + user.id);
    socket.join('session:' + jti);
    const expiry = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, expires * 1000 - Date.now()),
    );
    socket.once('disconnect', () => clearTimeout(expiry));
    socket.on('project:join', (payload, ack) => {
      const projectId = Number(payload?.projectId ?? payload);
      const allowed = Number.isSafeInteger(projectId) && !!member.get(projectId, user.id);
      if (allowed) socket.join('project:' + projectId);
      if (typeof ack === 'function') ack({ ok: allowed });
    });
  });
  return io;
}

// Emit only after the SQLite transaction commits. Clients reload their authorized views.
export function broadcast(db, io, projectId, event, data, notes = []) {
  const room = 'project:' + projectId;
  io.to(room).emit(event, { projectId, ...data });
  const members = db
    .prepare('SELECT user_id FROM project_members WHERE project_id=?')
    .all(projectId);
  for (const { user_id } of members) {
    const personal = io.to('user:' + user_id);
    personal.emit('dashboard:changed', { projectId });
    if (event === 'task:deleted') personal.emit('notification:removed');
  }
  for (const note of notes) io.to('user:' + note.user_id).emit('notification:new', note);
}
