let projects = [],
  version = 0;
async function dashboard() {
  const generation = ++version;
  const result = await api('projects');
  if (generation !== version) return;
  projects = result.projects;
  main.innerHTML = `<section class="row spread wrap top"><div><span class="eyebrow">WORKSPACE</span><h1>Your projects</h1></div>
 <button data-act="newProject" class="primary">${icon('plus')}New project</button></section>
 <div class="projects">${
   projects
     .map(
       (p) => `<article class="panel stack project">
 <div class="row spread"><span class="role">${icon('panels-top-left')} ${p.role === 'owner' ? 'Owner' : 'Member'}</span>
 ${p.owner_id === me.id ? `<button data-act="removeProject" data-id="${p.id}" class="square danger" aria-label="Delete ${esc(p.name)}">${icon('trash-2', 17)}</button>` : ''}</div>
 <a class="stack" href="/board.html?id=${p.id}"><h2>${esc(p.name)}</h2>
 <p class="copy">${esc(p.description || 'Open this project to plan your tasks.')}</p>
 ${progress(p.done, p.total)}<div class="row spread"><span class="row">${team(p.members)}<small>${p.memberCount} member${p.memberCount === 1 ? '' : 's'}</small></span> ${icon('arrow-up-right')}</div></a>
 </article>`,
     )
     .join('') ||
   '<section class="empty stack"><h2>Start your first board</h2><p>Create a project, then invite your team by email.</p><button class="primary" data-act="newProject">Create project</button></section>'
 }</div>`;
}
actions.newProject = () =>
  show(
    'New project',
    `<form class="stack" data-form="project"><label>Project name<input name="name" required maxlength="70"></label>
<label>Description<textarea name="description" maxlength="350"></textarea></label><button class="primary">Create project</button></form>`,
  );
forms.project = async (data) => {
  const { project } = await api('projects', 'POST', data);
  location.assign('/board.html?id=' + project.id);
};
actions.removeProject = (id) => {
  const p = projects.find((x) => x.id === Number(id));
  show(
    'Delete this project?',
    `<div class="stack"><p>Deleting <strong>${esc(p.name)}</strong> removes its tasks, comments and notifications for everyone. This cannot be undone.</p>
 <button class="danger secondary" data-act="confirm" data-id="${id}">Delete permanently</button><button data-act="close">Cancel</button></div>`,
  );
};
actions.confirm = async (id) => {
  await api('projects/' + id, 'DELETE');
  modal.close();
  await dashboard();
  await refreshInbox();
  toast('Project deleted');
};
start(dashboard);
