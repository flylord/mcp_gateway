import { Body, Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import type { Upstream } from '../config/upstreams.js';
import { UpstreamStore } from '../config/upstream-store.js';
import { LoginCsrf, readCookie } from '../login/csrf.js';
import { messagePage, PASSWORD_TOGGLE_SCRIPT_SRC } from '../login/login-page.js';
import { UPSTREAM_AUTHORIZATION, type UpstreamAuthorization } from '../mcp/upstream-authorization.js';
import { tokensPage, type TokenRow } from './tokens-page.js';
import { checkUpstream } from './upstream-check.js';
import { UserCredentials } from './user-credentials.js';
import { SESSION_COOKIE, sessionCookie, type WebSession, WebSessions } from './web-sessions.js';

type Form = Record<string, unknown>;

function text(form: Form, name: string): string {
  const value = form[name];
  return typeof value === 'string' ? value : '';
}

@Controller('tokens')
export class TokensController {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
    @Inject(WebSessions) private readonly sessions: WebSessions,
    @Inject(UserCredentials) private readonly credentials: UserCredentials,
    @Inject(LoginCsrf) private readonly csrf: LoginCsrf,
    @Inject(UPSTREAM_AUTHORIZATION) private readonly authorization: UpstreamAuthorization,
    @Inject(UpstreamStore) private readonly upstreams: UpstreamStore,
  ) {}

  @Get()
  async show(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await this.session(req, res);
    if (session === undefined) {
      return;
    }
    await this.render(res, session, 200);
  }

  @Post('logout')
  logout(@Body() form: Form, @Req() req: Request, @Res() res: Response): void {
    const session = this.sessions.get(readCookie(req.headers.cookie, SESSION_COOKIE));
    if (session !== undefined && this.csrf.verify(session.id, text(form, 'csrf'))) {
      this.sessions.delete(session.id);
    }
    res.setHeader('Set-Cookie', sessionCookie('', this.secure(), 0));
    this.protect(res);
    res.redirect(303, '/login');
  }

  @Post(':name')
  async change(@Param('name') name: string, @Body() form: Form, @Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await this.session(req, res);
    if (session === undefined) {
      return;
    }
    if (!this.csrf.verify(session.id, text(form, 'csrf'))) {
      this.send(res, 403, messagePage('Request refused', 'The form was not accepted. Reload the page and try again.'));
      return;
    }
    const upstream = (await this.offered(session.user.id)).find((item) => item.name === name);
    if (upstream === undefined) {
      this.send(res, 404, messagePage('Not found', 'This server does not take a token of your own.'));
      return;
    }
    if (text(form, 'action') === 'check') {
      const credential = await this.authorization.authorization(upstream, session.user.id);
      if (credential.kind === 'missing') {
        await this.render(res, session, 400, `${upstream.name}: No token is saved.`);
        return;
      }
      if (upstream.type === 'rest') {
        await this.render(res, session, 200, `${upstream.name}: Check is not available for REST upstreams.`);
        return;
      }
      const result = await checkUpstream(upstream.url, credential.header, this.config.env.upstreamTimeoutMs);
      if (result.ok) await this.render(res, session, 200, undefined, `${upstream.name}: The token works.`);
      else await this.render(res, session, 200, `${upstream.name}: ${result.reason}`);
      return;
    }
    if (text(form, 'action') === 'delete') {
      await this.credentials.delete(session.user.id, upstream.name);
    } else {
      const secret = this.secret(upstream, form);
      if (typeof secret !== 'string') {
        await this.render(res, session, 400, `${upstream.name}: ${secret.error}`);
        return;
      }
      await this.credentials.save(session.user.id, upstream.name, secret);
    }
    this.protect(res);
    res.redirect(303, '/tokens');
  }

  private secret(upstream: Upstream, form: Form): string | { error: string } {
    if (upstream.auth.type === 'basic') {
      const user = text(form, 'basic_user').trim();
      const password = text(form, 'basic_password');
      if (user === '' || password === '') {
        return { error: 'Enter both the user and the application password.' };
      }
      if (user.includes(':')) {
        return { error: 'The user must not contain a colon.' };
      }
      return `${user}:${password}`;
    }
    const token = text(form, 'token').trim();
    if (token === '') {
      return { error: 'Enter a token.' };
    }
    return token;
  }

  private async offered(userId: number): Promise<Upstream[]> {
    const granted = await this.credentials.grantedUpstreams(userId);
    return (await this.upstreams.list()).filter((item) => item.auth.mode === 'per_user' && granted.has(item.name));
  }

  private async render(res: Response, session: WebSession, status: number, error?: string, notice?: string): Promise<void> {
    const saved = await this.credentials.statuses(session.user.id);
    const rows: TokenRow[] = (await this.offered(session.user.id)).map((item) => ({ upstream: item.name, type: item.auth.type, updatedAt: saved.get(item.name) }));
    this.send(res, status, tokensPage({ username: session.user.username, csrf: this.csrf.token(session.id), rows, error, notice }));
  }

  private async session(req: Request, res: Response): Promise<WebSession | undefined> {
    const session = this.sessions.get(readCookie(req.headers.cookie, SESSION_COOKIE));
    if (session !== undefined && (await this.credentials.isActiveUser(session.user.id))) {
      return session;
    }
    if (session !== undefined) {
      this.sessions.delete(session.id);
    }
    this.protect(res);
    res.redirect(302, '/login');
    return undefined;
  }

  private secure(): boolean {
    return this.config.env.issuer.startsWith('https:');
  }

  private protect(res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; script-src ${PASSWORD_TOGGLE_SCRIPT_SRC}; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`);
  }

  private send(res: Response, status: number, html: string): void {
    this.protect(res);
    res.status(status).type('html').send(html);
  }
}
