import { createHash } from 'node:crypto';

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
.password { position: relative; margin-top: .25rem; }
.password input { margin-top: 0; padding-right: 2.5rem; }
.password button { position: absolute; top: 0; right: 0; bottom: 0; margin: 0; width: auto; padding: 0 .6rem; border: 0; background: none; color: #71717a; cursor: pointer; display: flex; align-items: center; }
.password button:hover { color: #18181b; }
.password svg { width: 1.25rem; height: 1.25rem; }
.hidden { display: none; }
</style>
</head>
<body><main>
${body}
</main>
<script>${PASSWORD_TOGGLE_SCRIPT}</script>
</body>
</html>`;
}

const PASSWORD_TOGGLE_SCRIPT =
  "document.querySelectorAll('[data-toggle-password]').forEach(function(b){b.addEventListener('click',function(){var i=b.parentElement.querySelector('input'),s=i.type==='password';i.type=s?'text':'password';b.querySelector('[data-eye]').classList.toggle('hidden',s);b.querySelector('[data-eye-off]').classList.toggle('hidden',!s);b.setAttribute('aria-label',s?'Hide password':'Show password');});});";

export const PASSWORD_TOGGLE_SCRIPT_SRC = `'sha256-${createHash('sha256').update(PASSWORD_TOGGLE_SCRIPT).digest('base64')}'`;

const EYE =
  '<svg data-eye viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF =
  '<svg data-eye-off class="hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

export function passwordInput(name: string, autocomplete: string, minLength?: number): string {
  const min = minLength === undefined ? '' : ` minlength="${minLength}"`;
  return `<span class="password"><input name="${name}" type="password" autocomplete="${autocomplete}"${min} required><button type="button" data-toggle-password aria-label="Show password" title="Show password">${EYE}${EYE_OFF}</button></span>`;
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
<label>Password${passwordInput('password', 'current-password')}</label>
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
<label>New password${passwordInput('new_password', 'new-password', options.minLength)}</label>
<label>Repeat new password${passwordInput('confirm_password', 'new-password', options.minLength)}</label>
<button type="submit">Change password and continue</button>
</form>`,
  );
}

export function messagePage(title: string, message: string): string {
  return layout(title, `<h1>${escapeHtml(title)}</h1>\n<p>${escapeHtml(message)}</p>`);
}
