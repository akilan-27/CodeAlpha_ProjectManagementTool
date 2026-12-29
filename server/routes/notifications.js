import { Router } from 'express';
import { numberId, requireValue } from '../middleware/errorHandler.js';

export function notify(db, user, project, task, type, message) {
  return db
    .prepare(
      `INSERT INTO notifications(user_id,project_id,task_id,type,message)
 VALUES(?,?,?,?,?) RETURNING *`,
    )
    .get(user, project, task, type, message);
}
export function notificationsRoutes(db, io) {
  const router = Router();
  const inbox = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50');
  const count = db
    .prepare('SELECT count(*) FROM notifications WHERE user_id=? AND is_read=0')
    .pluck();
  router.get('/', (req, res) =>
    res.json({ notifications: inbox.all(req.user.id), unreadCount: count.get(req.user.id) }),
  );
  function updated(req, res) {
    io.to('user:' + req.user.id).emit('notification:read');
    res.json({ unreadCount: count.get(req.user.id) });
  }
  router.patch('/read-all', (req, res) => {
    db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id);
    updated(req, res);
  });
  router.patch('/:id/read', (req, res) => {
    const result = db
      .prepare('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?')
      .run(numberId(req.params.id), req.user.id);
    requireValue(result.changes, 'Notification not found.', 404);
    updated(req, res);
  });
  return router;
}
