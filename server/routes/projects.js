import { Router } from 'express';
import { numberId, requireValue, textField } from '../middleware/errorHandler.js';
import { broadcast } from '../socket.js';
import { notify } from './notifications.js';
import { createTask, taskSelect } from './tasks.js';

export function projectsRoutes(db, io) {
  const router = Router();
  const members = db.prepare(`SELECT u.id,u.name,u.avatar_color AS avatarColor,m.role
   FROM project_members m JOIN users u ON m.user_id=u.id WHERE m.project_id=? ORDER BY m.id`);
  const create = db.transaction((name, description, owner) => {
    const project = db
      .prepare('INSERT INTO projects(name,description,owner_id) VALUES(?,?,?) RETURNING *')
      .get(name, description, owner);
    db.prepare("INSERT INTO project_members(project_id,user_id,role) VALUES(?,?,'owner')").run(
      project.id,
      owner,
    );
    return project;
  });
  router.post('/', (req, res) => {
    const project = create.immediate(
      textField(req.body.name, 'Project name', 70),
      textField(req.body.description, 'Description', 350, 0),
      req.user.id,
    );
    io.to('user:' + req.user.id).emit('dashboard:changed', { projectId: project.id });
    res.status(201).json({ project });
  });
  router.get('/', (req, res) => {
    const projects = db
      .prepare(
        `SELECT p.*,m.role,count(t.id) AS total,
    count(*) FILTER(WHERE t.status='done') AS done,
    count(*) FILTER(WHERE t.status='todo') AS todo,
    count(*) FILTER(WHERE t.status='in_progress') AS inProgress,
    count(*) FILTER(WHERE t.status='review') AS review
    FROM projects p JOIN project_members m ON m.project_id=p.id
    LEFT JOIN tasks t ON t.project_id=p.id WHERE m.user_id=? GROUP BY p.id ORDER BY p.id DESC`,
      )
      .all(req.user.id);
    for (const p of projects) {
      p.members = members.all(p.id);
      p.memberCount = p.members.length;
    }
    res.json({ projects });
  });
  router.param('id', (req, res, next, value) => {
    const project = db.prepare('SELECT * FROM projects WHERE id=?').get(numberId(value));
    requireValue(project, 'Project not found.', 404);
    requireValue(
      db
        .prepare('SELECT 1 FROM project_members WHERE project_id=? AND user_id=?')
        .get(project.id, req.user.id),
      'Project membership required.',
      403,
    );
    req.project = project;
    next();
  });
  router.get('/:id', (req, res) => {
    const p = req.project;
    const tasks = db
      .prepare(taskSelect + ' WHERE t.project_id=? ORDER BY t.position,t.id')
      .all(p.id);
    res.json({ project: { ...p, members: members.all(p.id), tasks } });
  });
  router.delete('/:id', (req, res) => {
    const { id, owner_id } = req.project;
    requireValue(owner_id === req.user.id, 'Only the owner may delete this project.', 403);
    const team = members.all(id);
    db.prepare('DELETE FROM projects WHERE id=?').run(id);
    io.to('project:' + id).emit('project:deleted', { projectId: id });
    io.in('project:' + id).socketsLeave('project:' + id);
    for (const u of team) {
      const personal = io.to('user:' + u.id);
      personal.emit('dashboard:changed', { projectId: id });
      personal.emit('notification:removed');
    }
    res.json({ ok: true });
  });
  router.post('/:id/members', (req, res) => {
    const project = req.project;
    const email = textField(req.body.email, 'Email', 254).toLowerCase();
    const user = db
      .prepare('SELECT id,name,avatar_color AS avatarColor FROM users WHERE email=?')
      .get(email);
    requireValue(user, 'No account with that email. Ask your teammate to register first.', 404);
    const note = db
      .transaction(() => {
        const inserted = db
          .prepare('INSERT OR IGNORE INTO project_members(project_id,user_id) VALUES (?,?)')
          .run(project.id, user.id);
        requireValue(inserted.changes, 'Already a project member.', 409);
        return notify(
          db,
          user.id,
          project.id,
          null,
          'project_invite',
          req.user.name + ' added you to ' + project.name,
        );
      })
      .immediate();
    broadcast(db, io, project.id, 'member:added', { userId: user.id }, [note]);
    res.status(201).json({ member: user });
  });
  router.post('/:id/tasks', createTask(db, io));
  return router;
}
