import { All, Controller, NotImplementedException, UseGuards } from '@nestjs/common';
import { McpAuthGuard } from './mcp-auth.guard.js';

/** Entry for /mcp/<name>; the proxy replaces the 501 placeholder. */
@Controller('mcp')
@UseGuards(McpAuthGuard)
export class McpController {
  @All(':name')
  handle(): never {
    throw new NotImplementedException({ error: 'not_implemented' });
  }
}
