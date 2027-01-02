import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { EventService } from 'src/modules/core/services/event.service';

import { McpAuthService } from '../auth/mcp-auth.service';
import { readFileLink } from '../server/file-link';

/** Opens the links of get_activity_file: the link is the only credential */
@ApiExcludeController()
@Controller('mcp/files')
export class McpFilesController {
  constructor(
    private readonly auth: McpAuthService,
    private readonly events: EventService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
  ) {}

  @Throttle(RATE_LIMITS.mcpFile)
  @Get(':token')
  // Private data: never from a shared cache
  @Header('Cache-Control', 'private, no-store')
  async download(@Param('token') token: string): Promise<StreamableFile> {
    const link = readFileLink(this.config.get('JWT_SECRET_KEY'), token);
    const user = link && (await this.auth.readerOf(link.grantId));
    if (!user) {
      throw new ForbiddenException(
        'This link is invalid or has expired: call get_activity_file again for a new one.',
      );
    }
    const { body, size, fileName } = await this.events.getEventOriginalFile(
      user,
      link.eventId,
    );
    return new StreamableFile(body, {
      type: 'application/octet-stream',
      disposition: `attachment; filename="${fileName}"`,
      length: size,
    });
  }
}
