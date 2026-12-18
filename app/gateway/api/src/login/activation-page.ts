import { escapeHtml, formError, hidden, layout, passwordInput } from './login-page.js';

export interface ActivationFormOptions {
  token: string;
  csrf: string;
  username: string;
  minLength: number;
  needsPassword: boolean;
  qrDataUri?: string;
  secret?: string;
  error?: string;
}

function groups(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, '$1 ');
}

export function activationForm(options: ActivationFormOptions): string {
  const password = options.needsPassword
    ? `<label>Password${passwordInput('password', 'new-password', options.minLength)}</label>
<label>Repeat password${passwordInput('confirm', 'new-password', options.minLength)}</label>
<p class="note">At least ${options.minLength} characters.</p>`
    : '';
  const totp =
    options.qrDataUri !== undefined && options.secret !== undefined
      ? `<p class="note">Scan this code with an authenticator app, then enter the 6 digit code it shows.</p>
<img src="${options.qrDataUri}" alt="Authenticator QR code" width="200" height="200">
<p class="note">Or enter this key by hand: <code data-secret>${escapeHtml(groups(options.secret))}</code></p>
<label>Authenticator code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required></label>`
      : '';
  return layout(
    'Set up your account',
    `<h1>Set up your account</h1>
<p class="note">${escapeHtml(options.username)}</p>
${formError(options.error)}
<form method="post" action="/activate/${escapeHtml(options.token)}">
${hidden('csrf', options.csrf)}
${password}
${totp}
<button type="submit">Save</button>
</form>`,
  );
}

export function activationDone(username: string): string {
  return layout(
    'Account ready',
    `<h1>Your account is ready</h1>
<p>${escapeHtml(username)} can now sign in with the new password and the authenticator code.</p>
<p><a href="/login">Sign in</a></p>`,
  );
}
