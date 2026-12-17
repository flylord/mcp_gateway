import { Body, Controller, Get, Inject, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { LoginService, MIN_PASSWORD_LENGTH } from '../auth/login-service.js';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { AuthorizationService } from '../oauth/authorize.js';
import { PendingAuthorizationNotFound } from '../oauth/pending-authorizations.js';
import { CSRF_COOKIE, LoginCsrf, readCookie } from './csrf.js';
import { loginForm, messagePage, PASSWORD_TOGGLE_SCRIPT_SRC, passwordChangeForm } from './login-page.js';
import { PasswordChangeTickets } from './password-change-tickets.js';
import { sessionCookie, WebSessions } from '../tokens/web-sessions.js';

type Form = Record<string, unknown>;

const INVALID = 'Invalid username, password or code.';
const EXPIRED = 'This sign in request has expired. Start again from the application.';

function text(form: Form, name: string): string {
  const value = form[name];
  return typeof value === 'string' ? value : '';
}

@Controller('login')
export class LoginController {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
    @Inject(AuthorizationService) private readonly authorization: AuthorizationService,
    @Inject(LoginService) private readonly logins: LoginService,
    @Inject(LoginCsrf) private readonly csrf: LoginCsrf,
    @Inject(PasswordChangeTickets) private readonly tickets: PasswordChangeTickets,
    @Inject(WebSessions) private readonly sessions: WebSessions,
  ) {}

  @Get()
  show(@Query('request') requestId: unknown, @Req() req: Request, @Res() res: Response): void {
    const standalone = requestId === undefined || requestId === '';
    const request = typeof requestId === 'string' ? this.authorization.pending(requestId) : undefined;
    if (!standalone && request === undefined) {
      this.send(res, 400, messagePage('Sign in expired', EXPIRED));
      return;
    }
    let cookie = readCookie(req.headers.cookie, CSRF_COOKIE);
    if (cookie === undefined) {
      cookie = this.csrf.newCookieValue();
      const secure = this.config.env.issuer.startsWith('https:') ? '; Secure' : '';
      res.setHeader('Set-Cookie', `${CSRF_COOKIE}=${cookie}; Path=/login; HttpOnly; SameSite=Strict; Max-Age=1800${secure}`);
    }
    this.send(res, 200, this.loginPage(standalone ? '' : (requestId as string), this.csrf.token(cookie)));
  }

  @Post()
  async login(@Body() form: Form, @Req() req: Request, @Res() res: Response): Promise<void> {
    const csrf = text(form, 'csrf');
    if (!this.csrf.verify(readCookie(req.headers.cookie, CSRF_COOKIE), csrf)) {
      this.send(res, 403, messagePage('Sign in refused', 'The form was not accepted. Reload the sign in page and try again.'));
      return;
    }
    const requestId = text(form, 'request');
    if (requestId !== '' && this.authorization.pending(requestId) === undefined) {
      this.send(res, 400, messagePage('Sign in expired', EXPIRED));
      return;
    }
    const username = text(form, 'username').trim().toLowerCase();
    const result = await this.logins.authenticate(username, text(form, 'password'), text(form, 'totp'));
    if (!result.ok) {
      this.send(res, 401, this.loginPage(requestId, csrf, username, INVALID));
      return;
    }
    if (result.mustChangePassword) {
      const ticket = this.tickets.create({ user: result.user, requestId });
      this.send(res, 200, passwordChangeForm({ ticket, csrf, minLength: MIN_PASSWORD_LENGTH }));
      return;
    }
    await this.finish(res, requestId, result.user);
  }

  @Post('password')
  async changePassword(@Body() form: Form, @Req() req: Request, @Res() res: Response): Promise<void> {
    const csrf = text(form, 'csrf');
    if (!this.csrf.verify(readCookie(req.headers.cookie, CSRF_COOKIE), csrf)) {
      this.send(res, 403, messagePage('Sign in refused', 'The form was not accepted. Reload the sign in page and try again.'));
      return;
    }
    const ticketId = text(form, 'ticket');
    const ticket = this.tickets.get(ticketId);
    if (ticket === undefined) {
      this.send(res, 400, messagePage('Sign in expired', EXPIRED));
      return;
    }
    const error = await this.logins.changePassword(ticket.user.id, text(form, 'new_password'), text(form, 'confirm_password'));
    if (error !== undefined) {
      this.send(res, 400, passwordChangeForm({ ticket: ticketId, csrf, minLength: MIN_PASSWORD_LENGTH, error }));
      return;
    }
    this.tickets.delete(ticketId);
    await this.finish(res, ticket.requestId, ticket.user);
  }

  private async finish(res: Response, requestId: string, user: { id: number; username: string }): Promise<void> {
    res.locals.connectionUser = user.id;
    if (requestId === '') {
      this.protect(res);
      res.setHeader('Set-Cookie', sessionCookie(this.sessions.create(user), this.config.env.issuer.startsWith('https:')));
      res.redirect(302, '/tokens');
      return;
    }
    let location: string;
    try {
      location = await this.authorization.complete(requestId, user);
    } catch (err) {
      if (!(err instanceof PendingAuthorizationNotFound)) throw err;
      this.send(res, 400, messagePage('Sign in expired', EXPIRED));
      return;
    }
    this.protect(res);
    res.locals.connectionResult = new URL(location).searchParams.get('error') === 'access_denied' ? 'access_denied' : 'code_issued';
    res.redirect(302, location);
  }

  private loginPage(requestId: string, csrf: string, username?: string, error?: string): string {
    const request = requestId === '' ? undefined : this.authorization.pending(requestId);
    return loginForm({ requestId, csrf, clientName: request && (request.clientName ?? request.clientId), upstream: request?.upstream, username, error });
  }

  private protect(res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; script-src ${PASSWORD_TOGGLE_SCRIPT_SRC}; frame-ancestors 'none'; base-uri 'none'`);
  }

  private send(res: Response, status: number, html: string): void {
    this.protect(res);
    res.status(status).type('html').send(html);
  }
}
