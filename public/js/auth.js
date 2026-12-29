const register = page === 'register';
const next = params.get('next');
const destination = /^\/board\.html\?id=\d+(?:&task=\d+)?$/.test(next) ? next : '/';
forms.account = async (data) => {
  await api('auth/' + page, 'POST', data);
  location.replace(destination);
};
main.innerHTML = `<section class="intro">${logo}
<div><span class="eyebrow">TEAM WORKSPACE</span><h1>A shared view<br>of your work.</h1>
<p>Plan a milestone, assign the next task and keep the conversation on the card.</p></div>
<div class="row welcome-steps">${icon('columns-3')} Project boards &nbsp; ${icon('messages-square')} Live discussions</div></section>
<section class="panel stack auth"><h2>${register ? 'Create an account' : 'Sign in to Waypoint'}</h2>
<form class="stack" data-form="account">
${register ? '<label>Full name<input name="name" autocomplete="name" minlength="2" maxlength="64" required></label>' : ''}
<label>Email<input name="email" type="email" autocomplete="email" required maxlength="254"></label>
<label>Password<input type="password" name="password" required minlength="8" maxlength="72" autocomplete="${register ? 'new-password' : 'current-password'}" placeholder="At least 8 characters"></label>
<button class="primary">${register ? 'Create account' : 'Sign in'} ${icon('arrow-right')}</button></form>
<a class="btn" href="/${register ? 'login' : 'register'}.html?next=${encodeURIComponent(destination)}">${register ? 'Already registered? Sign in' : 'New to Waypoint? Register'}</a>
</section>`;
