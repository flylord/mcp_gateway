import { All, Controller, Headers, Inject, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { bearerChallenge } from './discovery.js';

/** Answers every /mcp/<name> request with a 401 challenge until token verification exists. */
@Controller('mcp')
export class McpChallengeController {
  constructor(@Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig) {}

  @All(':name')
  challenge(@Param('name') name: string, @Headers('authorization') authorization: string | undefined, @Res() res: Response): void {
    if (!this.config.upstreams.some((u) => u.name === name)) throw new NotFoundException();
    const presented = /^Bearer\s+\S/i.test(authorization ?? '');
    res
      .status(401)
      .setHeader('WWW-Authenticate', bearerChallenge(this.config.env.issuer, name, presented))
      .json({ error: presented ? 'invalid_token' : 'unauthorized' });
  }
}
