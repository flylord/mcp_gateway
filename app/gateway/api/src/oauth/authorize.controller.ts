import { Controller, Get, Inject, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AuthorizationService } from './authorize.js';

@Controller('authorize')
export class AuthorizeController {
  constructor(@Inject(AuthorizationService) private readonly service: AuthorizationService) {}

  @Get()
  async authorize(@Query() query: Record<string, unknown>, @Res() res: Response): Promise<void> {
    const result = await this.service.start(query);
    if (result.kind === 'error') res.locals.connectionResult = result.body.error;
    else if (result.kind === 'login') res.locals.connectionResult = 'login_required';
    else {
      const error = new URL(result.location).searchParams.get('error');
      res.locals.connectionResult = ['invalid_request', 'invalid_target', 'unsupported_response_type'].includes(error ?? '') ? error : 'redirect_error';
    }
    res.setHeader('Cache-Control', 'no-store');
    if (result.kind === 'error') {
      res.status(result.status).json(result.body);
      return;
    }
    res.redirect(302, result.location);
  }
}
