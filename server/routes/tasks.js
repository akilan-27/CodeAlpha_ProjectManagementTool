import { Router } from 'express';
import { numberId, requireValue, textField } from '../middleware/errorHandler.js';
import { broadcast } from '../socket.js';
import { notify } from './notifications.js';

export const taskSelect = `SELECT t.*,u.name AS assigneeName,u.avatar_color AS avatarColor,
 (SELECT count(*) FROM task_comments c WHERE c.task_id=t.id) AS commentCount
 FROM tasks t LEFT JOIN users u ON t.assignee_id=u.id`;
const labels = { todo: 'To Do', in_progress: 'In Progress', review: 'In Review', done: 'Done' };
function fields(db, project, body, old = {}) {
  const {
    title = old.title,
    description = old.description,
    status = old.status ?? 'todo',
    priority = old.priority ?? 'medium',
    position = old.position ?? 0,
    assigneeId = old.assignee_id,
    dueDate = old.due_date,
  } = body;
  requireValue(typeof status === 'string' && Object.hasOwn(labels, status), 'Invalid task stage.');
  requireValue(['low', 'medium', 'high'].includes(priority), 'Invalid priority.');
  requireValue(Number.isSafeInteger(position) && position >= 0, 'Invalid position.');
  const assignee =
    assigneeId == null || assigneeId === '' ? null : numberId(assigneeId, 'assignee');
  if (assignee)
    requireValue(
      db
        .prepare('SELECT 1 FROM project_members WHERE project_id=? AND user_id=?')
        .get(project, assignee),
      'Choose a project member.',
    );
  const due = dueDate ?? '';
  requireValue(
    typeof due === 'string' &&
      (!due ||
        (/^\d{4}-\d{2}-\d{2}$/.test(due) &&
          Number.isFinite(Date.parse(due)) &&
          new Date(due).toISOString().slice(0, 10) === due)),
    'Invalid due date.',
  );
  return [
    textField(title, 'Title', 100),
    textField(description, 'Description', 1500, 0),
    status,
    priority,
    position,
    assignee,
    due || null,
  ];
}
function alerts(db, task, actor, old = {}) {
  const notes = [];
  const { id, project_id, assignee_id, created_by, title, status } = task;
  if (assignee_id && assignee_id !== old.assignee_id && assignee_id !== actor.id)
    notes.push(
      notify(
        db,
        assignee_id,
        project_id,
        id,
        'task_assigned',
        actor.name + ' assigned you “' + title + '”',
      ),
    );
  if (old.id && old.status !== status) {
    for (const user of new Set([assignee_id, created_by])) {
      if (user && user !== actor.id)
        notes.push(
          notify(
            db,
            user,
            project_id,
            id,
            'task_moved',
            actor.name + ' moved “' + title + '” to ' + labels[status],
          ),
        );
    }
  }
  return notes;
}
export function createTask(db, io) {
  return (req, res) => {
    const project = req.project.id;
    const { task, notes } = db
      .transaction(() => {
        const attrs = fields(db, project, req.body);
        const task = db
          .prepare(
            `INSERT INTO tasks(project_id,title,description,status,priority,position,assignee_id,due_date,created_by)
       VALUES(?,?,?,?,?,?,?,?,?) RETURNING *`,
          )
          .get(project, ...attrs, req.user.id);
        return { task, notes: alerts(db, task, req.user) };
      })
      .immediate();
    broadcast(db, io, project, 'task:created', { taskId: task.id }, notes);
    res.status(201).json({ task });
  };
}
export function tasksRoutes(db, io) {
  const router = Router();
  router.param('id', (req, res, next, value) => {
    const t = db.prepare('SELECT * FROM tasks WHERE id=?').get(numberId(value));
    requireValue(t, 'Task not found.', 404);
    requireValue(
      db
        .prepare('SELECT 1 FROM project_members WHERE project_id=? AND user_id=?')
        .get(t.project_id, req.user.id),
      'Project membership required.',
      403,
    );
    req.task = t;
    next();
  });
  router.patch('/:id', (req, res) => {
    const old = req.task;
    const { task, notes } = db
      .transaction(() => {
        const attrs = fields(db, old.project_id, req.body, old);
        const task = db
          .prepare(
            `UPDATE tasks SET title=?,description=?,status=?,priority=?,position=?,assignee_id=?,due_date=?,
       updated_at=CURRENT_TIMESTAMP, version=version+1 WHERE id=? AND version=? RETURNING *`,
          )
          .get(...attrs, old.id, numberId(req.body.version ?? old.version, 'version'));
        requireValue(task, 'Another member changed this task. Reopen it before saving.', 409);
        return { task, notes: alerts(db, task, req.user, old) };
      })
      .immediate();
    broadcast(db, io, task.project_id, 'task:updated', { taskId: task.id }, notes);
    res.json({ task });
  });
  router.delete('/:id', (req, res) => {
    const task = req.task;
    const change = db
      .prepare('DELETE FROM tasks WHERE id=? AND version=?')
      .run(task.id, numberId(req.body.version ?? task.version));
    requireValue(change.changes, 'Task has changed. Reopen it first.', 409);
    broadcast(db, io, task.project_id, 'task:deleted', { taskId: task.id });
    res.json({ ok: true });
  });
  router.get('/:id/comments', (req, res) => {
    const comments = db
      .prepare(
        `SELECT c.*,u.name,u.avatar_color AS avatarColor FROM task_comments c
    JOIN users u ON u.id=c.user_id WHERE task_id=? ORDER BY c.id`,
      )
      .all(req.task.id);
    res.json({ comments });
  });
  router.post('/:id/comments', (req, res) => {
    const t = req.task;
    const { comment, notes } = db
      .transaction(() => {
        const content = textField(req.body.content, 'Comment', 1000);
        const comment = db
          .prepare('INSERT INTO task_comments(task_id,user_id,content) VALUES(?,?,?) RETURNING *')
          .get(t.id, req.user.id, content);
        const notes = [];
        for (const user of new Set([t.assignee_id, t.created_by])) {
          if (user && user !== req.user.id)
            notes.push(
              notify(
                db,
                user,
                t.project_id,
                t.id,
                'task_comment',
                req.user.name + ' commented on “' + t.title + '”',
              ),
            );
        }
        return { comment, notes };
      })
      .immediate();
    broadcast(
      db,
      io,
      t.project_id,
      'comment:added',
      { taskId: t.id, commentId: comment.id },
      notes,
    );
    res.status(201).json({ comment });
  });
  return router;
}
