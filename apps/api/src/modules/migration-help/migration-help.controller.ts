import { ZodValidationPipe } from 'nestjs-zod';

import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  MigrationHelpRequestDto,
  migrationHelpRequestSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { MigrationHelpService } from './migration-help.service';

@ApiTags('Migration')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('migration/help')
export class MigrationHelpController {
  constructor(private readonly migrationHelp: MigrationHelpService) {}

  @Post()
  @HttpCode(204)
  @Throttle(RATE_LIMITS.publicWrite)
  @ApiOperation({
    summary: "Ask the instance's team to move the coach's team over",
    description:
      "Emails the tool, the number of athletes and whether an export exists, with the coach's name and email, to MIGRATION_HELP_NOTIFY_EMAIL, so the team can answer.",
  })
  @ApiResponse({ status: 204, description: 'The request was sent' })
  @ApiResponse({ status: 400, description: 'Invalid answers' })
  @ApiResponse({
    status: 503,
    description: 'MIGRATION_HELP_NOTIFY_EMAIL is not set on this instance',
  })
  request(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(migrationHelpRequestSchema))
    body: MigrationHelpRequestDto,
  ): Promise<void> {
    return this.migrationHelp.request(user.userId, body);
  }
}
