import { Body, Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import QRCode from 'qrcode';
import { type Activation, ActivationLinks, LINK_INVALID } from '../auth/activation-links.js';
import { MIN_PASSWORD_LENGTH } from '../auth/login-service.js';
import { base32Encode, totpUri } from '../auth/totp.js';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { activationDone, activationForm } from './activation-page.js';
import { CSRF_COOKIE, LoginCsrf, readCookie } from './csrf.js';
import { messagePage, PASSWORD_TOGGLE_SCRIPT_SRC } from './login-page.js';

type Form = Record<string, unknown>;

function text(form: Form, name: string): string {
  const value = form[name];
  if (typeof value === 'string') {
    return value;
  }
  return '';
}

@Controller('activate')
export class ActivationController {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
    @Inject(ActivationLinks) private readonly links: ActivationLinks,
    @Inject(LoginCsrf) private readonly csrf: LoginCsrf,
  ) {}

  @Get(':token')
  async show(@Param('token') token: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const activation = await this.links.open(token);
    if (activation === undefined) {
      this.send(res, 404, messagePage('Link not valid', LINK_INVALID));
      return;
    }
    let cookie = readCookie(req.headers.cookie, CSRF_COOKIE);
    if (cookie === undefined) {
      cookie = this.csrf.newCookieValue();
      const secure = this.config.env.issuer.startsWith('https:') ? '; Secure' : '';
      res.setHeader('Set-Cookie', `${CSRF_COOKIE}=${cookie}; Path=/activate; HttpOnly; SameSite=Strict; Max-Age=1800${secure}`);
    }
    this.send(res, 200, await this.form(token, this.csrf.token(cookie), activation));
  }

  @Post(':token')
  async submit(@Param('token') token: string, @Body() form: Form, @Req() req: Request, @Res() res: Response): Promise<void> {
    const csrf = text(form, 'csrf');
    if (!this.csrf.verify(readCookie(req.headers.cookie, CSRF_COOKIE), csrf)) {
      this.send(res, 403, messagePage('Not accepted', 'The form was not accepted. Open the link again and retry.'));
      return;
    }
    const result = await this.links.complete(token, { password: text(form, 'password'), confirm: text(form, 'confirm'), code: text(form, 'code') });
    if (result.ok) {
      this.send(res, 200, activationDone(result.username));
      return;
    }
    const activation = await this.links.open(token);
    if (activation === undefined) {
      this.send(res, 404, messagePage('Link not valid', LINK_INVALID));
      return;
    }
    this.send(res, 400, await this.form(token, csrf, activation, result.error));
  }

  private async form(token: string, csrf: string, activation: Activation, error?: string): Promise<string> {
    let qrDataUri: string | undefined;
    let secret: string | undefined;
    if (activation.totpSecret !== undefined) {
      const svg = await QRCode.toString(totpUri(activation.totpSecret, activation.username, this.config.env.issuer), { type: 'svg', margin: 2 });
      qrDataUri = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
      secret = base32Encode(activation.totpSecret);
    }
    return activationForm({ token, csrf, username: activation.username, minLength: MIN_PASSWORD_LENGTH, needsPassword: activation.needsPassword, qrDataUri, secret, error });
  }

  private send(res: Response, status: number, html: string): void {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src ${PASSWORD_TOGGLE_SCRIPT_SRC}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    );
    res.status(status).type('html').send(html);
  }
}
