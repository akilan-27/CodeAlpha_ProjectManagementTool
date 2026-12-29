# Waypoint

**CodeAlpha Full Stack Development Internship · Task 3 · Project Management Tool**

Waypoint is a collaborative Kanban board. Teams can invite members by email, assign tasks, discuss work on each card and see changes live through Socket.IO. A personal inbox tracks invitations, assignments, stage changes and comments.

## Features

- Create a project from the dashboard and see member avatars, completed tasks and progress for every project you belong to.
- Invite a registered user by email. Invitations grant membership immediately and appear in that user's in-app inbox.
- Move cards between **To Do**, **In Progress**, **In Review** and **Done** by dragging them or changing the stage in the editor.
- Assign work, set priority and due date, search task text, filter by assignee or priority and switch to **My tasks**.
- Keep the task editor open to read new comments as they arrive. Version checks protect edits from stale browser tabs.
- Open a notification to visit the corresponding board or task. Mark one or all notifications read.

## Run locally

Install Git and Node.js 24.2 or later in the Node 24 series with npm. The SQLite driver is native. If npm cannot use a matching binary, install Python and the C++ build tools for your platform.

```sh
git clone https://github.com/akilan-27/CodeAlpha_ProjectManagementTool.git
cd CodeAlpha_ProjectManagementTool
npm install
```

Copy `.env.example` to `.env`. In Windows PowerShell use `Copy-Item .env.example .env`. In macOS or Linux use `cp .env.example .env`. Local development works with the example settings.

```sh
npm run seed
npm test
npm start
```

Open [Waypoint on your computer](http://127.0.0.1:3103) and sign in. Press Ctrl+C to stop. The initial seed creates three fictional users, two group projects, nine tasks across four stages, six comments and three unread notifications. Future seed runs preserve existing changes. The test suite creates a temporary database.

## Demo accounts

| Name | Email | Password | Starting access |
| --- | --- | --- | --- |
| Maya Iyer | `maya@example.com` | `Waypoint!27` | Owns Product launch |
| Arun Roy | `arun@example.com` | `Waypoint!27` | Member of Product launch, owns Transit dashboard |
| Nila Joseph | `nila@example.com` | `Waypoint!27` | Member of both projects |

The demo logins are public. Use fictional data only.

### Two-window demo

1. Sign in as Maya in a normal browser window. Sign in as Arun in a private window. Using separate sessions keeps their cookies independent.
2. As Maya, create a project called **Spring release**. Select **Invite member** and enter `arun@example.com`.
3. Open the invitation from Arun's bell. Wait for **Live** on both boards.
4. As Maya, create a high-priority task and assign it to Arun. In Arun's window, select **My tasks** and open the card.
5. Open the same card in Maya's window. Leave a comment as Arun and check that Maya sees it without refreshing.
6. Close both editors and drag the card into **In Review**. Check the updated stage and notification in the other window.
7. To check permissions, sign in as Nila in a third session and try the new board URL. The server will deny access until someone adds her.

## Architecture

Four responsive HTML pages use CSS, vanilla JavaScript, native drag-and-drop and the Socket.IO browser client. Express serves the frontend and JSON API on one origin. SQLite stores users, sessions, projects, memberships, tasks, task comments and notifications. DM Sans and Lucide icons load locally from installed packages.

The server authenticates both HTTP requests and sockets with a signed JWT in a seven-day HttpOnly, SameSite cookie. A database session entry enables logout to revoke a token and disconnect its sockets. Passwords use bcrypt with cost 12. The app includes Helmet headers, account rate limits, origin checks, bound SQL parameters and escaped user text.

| Action | Owner | Member | Non-member |
| --- | --- | --- | --- |
| Read a board or join its live room | Yes | Yes | No |
| Invite an existing user | Yes | Yes | No |
| Create, update, assign or delete tasks and comment | Yes | Yes | No |
| Delete the project and its contents | Yes | No | No |

### Live collaboration

Each connection joins a personal `user:<userId>` room. The browser emits `project:join` with a `projectId` and the server checks membership before joining `project:<projectId>`. Changes are committed to SQLite before events are emitted. The client refreshes authorized data on updates and reconnects.

| Event | Audience | Behaviour |
| --- | --- | --- |
| `member:added` | Project | Refresh team members and assignment choices |
| `task:created`, `task:updated`, `task:deleted` | Project | Refresh cards, stages, progress and task counts |
| `comment:added` | Project | Refresh the card count and open discussion |
| `notification:new`, `notification:read`, `notification:removed` | Individual | Update the notification list and unread badge |
| `dashboard:changed` | Affected members | Refresh project summaries |
| `project:deleted` | Project | Return viewers to the dashboard |

A task assignment notifies the new assignee. Stage changes and comments notify the assignee and creator. The sender is excluded, and a person who is both creator and assignee gets one alert per event. Invite notifications stay in the app. No email is sent.

### Folder structure

| Path | Contents |
| --- | --- |
| [server/app.js](server/app.js) and [server/server.js](server/server.js) | Express setup, server lifecycle and security headers |
| [server/socket.js](server/socket.js) | Socket authentication, room membership and broadcasts |
| [server/db/](server/db/) | Database connection, SQL schema and repeatable seed |
| [server/middleware/](server/middleware/) | Session management, validation and error handling |
| [server/routes/](server/routes/) | Authentication, projects, tasks and notifications |
| [public/](public/) | Dashboard, board, login and registration pages |
| [public/js/](public/js/) and [public/css/](public/css/) | Client API, live events, forms and responsive styling |
| [tests/smoke.test.js](tests/smoke.test.js) | HTTP, database and multi-client WebSocket tests |

## REST API

Send JSON with `Content-Type: application/json`. The browser manages the session cookie. Private routes return 401 when signed out. Authenticated non-members get 403 on existing private projects and tasks. Errors contain an `error` message.

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | Public | Register with `name`, `email`, `password` and start a session |
| POST | `/api/auth/login` | Public | Sign in with email and password |
| POST | `/api/auth/logout` | Private | Revoke the session and disconnect associated sockets |
| GET | `/api/auth/me` | Private | Return the signed-in user |
| GET | `/api/projects` | Private | List your projects, team members and stage counts |
| POST | `/api/projects` | Private | Create a project with `name` and optional `description`. The creator becomes owner |
| GET | `/api/projects/:id` | Member | Return the board, members, tasks, assignees and comment counts |
| DELETE | `/api/projects/:id` | Owner | Delete the project and its dependent records |
| POST | `/api/projects/:id/members` | Member | Add an existing user by `email` and notify them |
| POST | `/api/projects/:id/tasks` | Member | Create a task with a required title |
| PATCH | `/api/tasks/:id` | Member | Edit fields, change stage or reassign a task |
| DELETE | `/api/tasks/:id` | Member | Delete a task, its comments and associated alerts |
| GET | `/api/tasks/:id/comments` | Member | Read comments in chronological order |
| POST | `/api/tasks/:id/comments` | Member | Add `content` of 1–1,000 characters |
| GET | `/api/notifications` | Private | Retrieve the newest 50 notifications and the total unread count |
| PATCH | `/api/notifications/:id/read` | Private | Mark one of your own notifications read |
| PATCH | `/api/notifications/read-all` | Private | Mark all your notifications read |

### Example task

```json
{
  "title": "Check mobile layouts",
  "description": "Review the registration form on a small screen.",
  "status": "in_progress",
  "priority": "high",
  "position": 2,
  "assigneeId": 2,
  "dueDate": "2027-01-12"
}
```

Use an assignee ID from the board's members or `null` for unassigned. Allowed stages are `todo`, `in_progress`, `review` and `done`. Priorities are `low`, `medium` and `high`. The editor sends the current task's `version` on edits and deletions. A stale version returns 409 so the user can reopen the updated card.

## Verification and configuration

Run `npm test` for eleven integration tests. The suite exercises all 17 API operations, all four pages, membership checks, stale edits, logout, cross-account notification access and Socket.IO traffic between multiple clients.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Local bind address |
| `PORT` | `3103` | HTTP and Socket.IO port |
| `DB_FILE` | `waypoint.sqlite` | Database path relative to the repository or an absolute path |
| `NODE_ENV` | `development` | Production enables secure cookies and skips demo accounts |
| `JWT_SECRET` | Empty | Local development generates a fresh key each launch, so restarts sign users out |

This app runs as a single server with local SQLite storage. Before public hosting, use a fresh database without demo logins, HTTPS, persistent storage and a reverse proxy that preserves the Host header and forwards WebSocket upgrades. Production requires a private random signing secret of at least 32 bytes. Create one locally using `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Keep the secret and `.env` outside source control.

## Two-minute LinkedIn video walkthrough script

| Time | Show | Suggested narration |
| --- | --- | --- |
| 0:00–0:15 | Dashboard | “Waypoint is my third full-stack project for CodeAlpha. The dashboard shows each project, its members and how much work the team has finished.” |
| 0:15–0:35 | Two browser windows | “I’ll create a project as Maya and invite Arun using his registered email. Arun receives a notification immediately and can open the new board from his inbox.” |
| 0:35–0:55 | Task editor | “I’ll create a task, set a due date and priority, and assign it to Arun. He can filter the board to his assignments and open the full description.” |
| 0:55–1:15 | Discussion and drag-and-drop | “Both teammates can see new comments as they arrive. When Arun moves the card to review, Maya’s board changes too. This avoids refreshing the page to check progress.” |
| 1:15–1:40 | Socket and database code | “Express checks membership before someone can join a project room. SQLite saves the change, then Socket.IO tells the other members to refresh that board. Personal notifications go to the relevant user.” |
| 1:40–2:00 | Test output and repository | “The tests check assignment, comments, real-time updates and permission boundaries. I’ve included the setup steps, demo accounts and API documentation in my public CodeAlpha_ProjectManagementTool repository.” |

Tag **@CodeAlpha** and include the [GitHub link](https://github.com/akilan-27/CodeAlpha_ProjectManagementTool) when sharing the recording. Keep credentials and private files out of the video.
