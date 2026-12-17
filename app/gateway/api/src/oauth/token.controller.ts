import { Body, Controller, HttpCode, Inject, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { TokenService } from './token.js';

@Controller('token')
export class TokenController {
  constructor(@Inject(TokenService) private readonly service: TokenService) {}

  @Post()
  @HttpCode(200)
  async token(@Body() body: Record<string, unknown> | undefined, @Res() res: Response): Promise<void> {
    const result = await this.service.exchange(body ?? {});
    if (result.kind === 'ok') {
      res.locals.connectionResult = body?.grant_type === 'refresh_token' ? 'token_refreshed' : 'token_issued';
    } else {
      // Repeated parameter names are caller-controlled. Other descriptions are fixed by TokenService.
      const description = result.body.error_description;
      const reason = description.startsWith('Repeated parameter:') ? 'Repeated parameter' : description;
      res.locals.connectionResult = result.body.error + ' (' + reason + ')';
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.status(result.kind === 'ok' ? 200 : result.status).json(result.body);
  }
}
