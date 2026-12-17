import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AccessTokenClaims } from '../oauth/access-tokens.js';
import { McpAccess } from './mcp-access.js';

export interface McpRequest extends Request {
  mcpClaims?: AccessTokenClaims;
}

/** Guards /mcp/:name and stores the verified claims on the request. */
@Injectable()
export class McpAuthGuard implements CanActivate {
  constructor(private readonly access: McpAccess) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<McpRequest>();
    const result = await this.access.check(String(req.params.name), req.headers.authorization);
    switch (result.kind) {
      case 'allowed':
        req.mcpClaims = result.claims;
        return true;
      case 'not_found':
        throw new NotFoundException();
      case 'unauthorized':
        http.getResponse<Response>().locals.connectionResult = result.error;
        http.getResponse<Response>().setHeader('WWW-Authenticate', result.challenge);
        throw new UnauthorizedException({ error: result.error });
      case 'forbidden':
        throw new ForbiddenException({ error: 'forbidden', error_description: 'No access to this upstream' });
    }
  }
}
