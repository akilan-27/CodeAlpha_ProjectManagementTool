import bcrypt from 'bcryptjs';
import { openDatabase } from './database.js';
export const demoPassword = 'Waypoint!27';
const people = [
  ['Maya Iyer', 'maya@example.com', '#00785e'],
  ['Arun Roy', 'arun@example.com', '#4f46e5'],
  ['Nila Joseph', 'nila@example.com', '#b04634'],
];
const projects = [
  [
    'Product launch',
    'Prepare the editorial calendar, finish the landing page and review the release.',
    0,
    [0, 1, 2],
  ],
  ['Transit dashboard', 'Turn public bus arrival data into a weekly dashboard.', 1, [1, 2]],
];
const tasks = [
  [0, 'Write the announcement', 'Draft a short post for the release.', 'todo', 'medium', 0, 5],
  [
    0,
    'Check mobile layouts',
    'Check the sign-up form at 375 and 768 pixels.',
    'todo',
    'high',
    2,
    2,
  ],
  [
    0,
    'Connect the signup form',
    'Handle failed submissions and add a confirmation.',
    'in_progress',
    'high',
    1,
    1,
  ],
  [
    0,
    'Review homepage copy',
    'Check the pricing table against the launch plan.',
    'review',
    'medium',
    0,
    3,
  ],
  [0, 'Define launch milestones', 'Agree on a release date and test window.', 'done', 'low', 2, -2],
  [
    1,
    'Import arrival logs',
    'Check source timestamps and remove duplicate trips.',
    'done',
    'high',
    1,
    -1,
  ],
  [1, 'Chart journey times', 'Compare peak and off-peak trips.', 'in_progress', 'medium', 2, 4],
  [
    1,
    'Verify missing stops',
    'Inspect null stop codes against the route list.',
    'review',
    'high',
    1,
    2,
  ],
  [
    1,
    'Publish the data dictionary',
    'Document the units and timezone of each field.',
    'todo',
    'low',
    2,
    6,
  ],
];
export function seed(db) {
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM seed_history WHERE name=?').get('boards-v1')) return;
    const users = people.map(
      ([name, email, color]) =>
        db
          .prepare('INSERT INTO users(name,email,password_hash,avatar_color) VALUES(?,?,?,?)')
          .run(name, email, bcrypt.hashSync(demoPassword, 12), color).lastInsertRowid,
    );
    const boards = projects.map(([name, description, owner, team]) => {
      const id = db
        .prepare('INSERT INTO projects(name,description,owner_id) VALUES(?,?,?)')
        .run(name, description, users[owner]).lastInsertRowid;
      for (const member of team)
        db.prepare('INSERT INTO project_members(project_id,user_id,role) VALUES(?,?,?)').run(
          id,
          users[member],
          member === owner ? 'owner' : 'member',
        );
      return id;
    });
    const cards = tasks.map(([p, title, desc, status, priority, who, days], i) => {
      const due = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
      return db
        .prepare(
          `INSERT INTO tasks(project_id,title,description,status,priority,position,assignee_id,created_by,due_date)
      VALUES(?,?,?,?,?,?,?,?,?)`,
        )
        .run(boards[p], title, desc, status, priority, i, users[who], users[projects[p][2]], due)
        .lastInsertRowid;
    });
    const comment = db.prepare('INSERT INTO task_comments(task_id,user_id,content) VALUES(?,?,?)');
    for (const [task, user, body] of [
      [1, 0, 'Please also try landscape mode.'],
      [1, 2, 'I will check it on the tablet this afternoon.'],
      [2, 0, 'Can we keep the form contents if the server is offline?'],
      [3, 1, 'The prices match the launch plan.'],
      [6, 1, 'Use the median for each weekday.'],
      [7, 2, 'Two rows are missing stop codes. I marked both for review.'],
    ])
      comment.run(cards[task], users[user], body);
    const note = db.prepare(
      'INSERT INTO notifications(user_id,project_id,task_id,type,message) VALUES(?,?,?,?,?)',
    );
    note.run(
      users[0],
      boards[0],
      cards[3],
      'task_comment',
      'Arun commented on Review homepage copy',
    );
    note.run(
      users[1],
      boards[0],
      cards[2],
      'task_assigned',
      'Maya assigned Connect the signup form to you',
    );
    note.run(users[2], boards[1], null, 'project_invite', 'Arun added you to Transit dashboard');
    db.prepare('INSERT INTO seed_history VALUES(?)').run('boards-v1');
  }).immediate();
  return db
    .prepare(
      `SELECT (SELECT count(*) FROM users) users,(SELECT count(*) FROM projects) projects,
 (SELECT count(*) FROM tasks) tasks,(SELECT count(*) FROM task_comments) comments,(SELECT count(*) FROM notifications) notifications`,
    )
    .get();
}
if (import.meta.main) {
  const db = openDatabase();
  try {
    if (process.env.NODE_ENV === 'production')
      console.log('Schema ready. Skipping demo accounts in production.');
    else console.log('Waypoint seed', seed(db));
  } finally {
    db.close();
  }
}
