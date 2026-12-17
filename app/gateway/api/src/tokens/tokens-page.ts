import type { UpstreamAuthType } from '../config/upstreams.js';
import { escapeHtml, formError, hidden, layout } from '../login/login-page.js';

export interface TokenRow {
  upstream: string;
  type: UpstreamAuthType;
  updatedAt?: Date;
}

function inputs(type: UpstreamAuthType): string {
  if (type === 'basic') {
    return `<label>User<input name="basic_user" autocomplete="off" required></label>
<label>Application password<input name="basic_password" type="password" autocomplete="new-password" required></label>`;
  }
  if (type === 'api_key') {
    return '<label>API key<input name="token" type="password" autocomplete="new-password" required></label>';
  }
  return '<label>Token<input name="token" type="password" autocomplete="new-password" required></label>';
}

function row(item: TokenRow, csrf: string): string {
  const action = `/tokens/${encodeURIComponent(item.upstream)}`;
  const status = item.updatedAt === undefined ? 'Not set' : `Saved, last changed ${escapeHtml(item.updatedAt.toISOString().slice(0, 16).replace('T', ' '))} UTC`;
  const remove =
    item.updatedAt === undefined
      ? ''
      : `<form method="post" action="${action}">
${hidden('csrf', csrf)}
${hidden('action', 'check')}
<button type="submit">Check</button>
</form>
<form method="post" action="${action}">
${hidden('csrf', csrf)}
${hidden('action', 'delete')}
<button type="submit">Delete</button>
</form>`;
  return `<section>
<h2>${escapeHtml(item.upstream)}</h2>
<p class="note">${status}</p>
<form method="post" action="${action}">
${hidden('csrf', csrf)}
${hidden('action', 'save')}
${inputs(item.type)}
<button type="submit">${item.updatedAt === undefined ? 'Save' : 'Replace'}</button>
</form>
${remove}
</section>`;
}

export function tokensPage(options: { username: string; csrf: string; rows: TokenRow[]; error?: string; notice?: string }): string {
  const list = options.rows.length === 0 ? '<p>No server needs a token of your own.</p>' : options.rows.map((item) => row(item, options.csrf)).join('\n');
  return layout(
    'My tokens',
    `<h1>My tokens</h1>
<p class="note">Signed in as ${escapeHtml(options.username)}. A saved token is never shown again.</p>
${formError(options.error)}
${options.notice === undefined ? '' : `<p class="note" role="status">${escapeHtml(options.notice)}</p>`}
${list}
<form method="post" action="/tokens/logout">
${hidden('csrf', options.csrf)}
<button type="submit">Sign out</button>
</form>`,
  );
}
