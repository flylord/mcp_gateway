const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char]!);
}

export function layout(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body { font-family: system-ui, sans-serif; background: #f4f4f5; margin: 0; }
main { max-width: 22rem; margin: 4rem auto; background: #fff; padding: 2rem; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,.1); }
h1 { font-size: 1.25rem; margin-top: 0; }
label { display: block; margin-top: 1rem; font-size: .9rem; }
input { box-sizing: border-box; width: 100%; padding: .5rem; margin-top: .25rem; font-size: 1rem; }
button { margin-top: 1.5rem; width: 100%; padding: .6rem; font-size: 1rem; }
.error { color: #b91c1c; }
.note { color: #52525b; font-size: .9rem; }
</style>
</head>
<body><main>
${body}
</main></body>
</html>`;
}

export function hidden(name: string, value: string): string {
  return `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
}

export function formError(message: string | undefined): string {
  return message === undefined ? '' : `<p class="error" role="alert">${escapeHtml(message)}</p>`;
}

export function loginForm(options: { requestId: string; csrf: string; clientName?: string; upstream?: string; username?: string; error?: string }): string {
  const note =
    options.clientName !== undefined && options.upstream !== undefined
      ? `${escapeHtml(options.clientName)} asks for access to <strong>${escapeHtml(options.upstream)}</strong>.`
      : 'Sign in to manage your upstream tokens.';
  return layout(
    'Sign in',
    `<h1>Sign in</h1>
<p class="note">${note}</p>
${formError(options.error)}
<form method="post" action="/login">
${hidden('request', options.requestId)}
${hidden('csrf', options.csrf)}
<label>Username<input name="username" autocomplete="username" required value="${escapeHtml(options.username ?? '')}"></label>
<label>Password<input name="password" type="password" autocomplete="current-password" required></label>
<label>Authenticator code<input name="totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required></label>
<button type="submit">Sign in</button>
</form>`,
  );
}

export function passwordChangeForm(options: { ticket: string; csrf: string; minLength: number; error?: string }): string {
  return layout(
    'Change password',
    `<h1>Change your password</h1>
<p class="note">Your password is temporary. Choose a new one with at least ${options.minLength} characters.</p>
${formError(options.error)}
<form method="post" action="/login/password">
${hidden('ticket', options.ticket)}
${hidden('csrf', options.csrf)}
<label>New password<input name="new_password" type="password" autocomplete="new-password" minlength="${options.minLength}" required></label>
<label>Repeat new password<input name="confirm_password" type="password" autocomplete="new-password" minlength="${options.minLength}" required></label>
<button type="submit">Change password and continue</button>
</form>`,
  );
}

export function messagePage(title: string, message: string): string {
  return layout(title, `<h1>${escapeHtml(title)}</h1>\n<p>${escapeHtml(message)}</p>`);
}
