import { Controller, Get, Inject, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AuthorizationService } from './authorize.js';

@Controller('authorize')
export class AuthorizeController {
  constructor(@Inject(AuthorizationService) private readonly service: AuthorizationService) {}

  @Get()
  async authorize(@Query() query: Record<string, unknown>, @Res() res: Response): Promise<void> {
    const result = await this.service.start(query);
    res.setHeader('Cache-Control', 'no-store');
    if (result.kind === 'error') {
      res.status(result.status).json(result.body);
      return;
    }
    res.redirect(302, result.location);
  }
}
