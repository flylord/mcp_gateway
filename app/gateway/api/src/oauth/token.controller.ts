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
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.status(result.kind === 'ok' ? 200 : result.status).json(result.body);
  }
}
