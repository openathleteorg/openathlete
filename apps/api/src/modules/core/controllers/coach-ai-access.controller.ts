import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { AthleteAiAccessDto } from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { CoachAiAccessService } from '../services/coach-ai-access.service';

@ApiTags('Coach')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('coach/ai-access')
export class CoachAiAccessController {
  constructor(private readonly aiAccess: CoachAiAccessService) {}

  @Get()
  @ApiOperation({
    summary: "Athletes who allowed the coach's AI assistant",
    description:
      'Every athlete of the coach, the demo athlete aside, with whether they allowed it and when the coach last asked.',
  })
  @ApiResponse({ status: 200, description: 'The athletes' })
  list(@JwtUser() user: AuthUser): Promise<AthleteAiAccessDto[]> {
    return this.aiAccess.list(user.userId);
  }

  @Throttle(RATE_LIMITS.publicWrite)
  @Post(':athleteId/request')
  @ApiOperation({
    summary: "Ask an athlete to allow the coach's AI assistant",
    description:
      'Emails the athlete a link to their settings, where they decide. A coach can ask the same athlete every three days at most.',
  })
  @ApiResponse({ status: 201, description: 'When the request left' })
  @ApiResponse({ status: 400, description: 'Allowed, or a demo athlete' })
  @ApiResponse({ status: 404, description: 'Not an athlete of this coach' })
  @ApiResponse({ status: 429, description: 'AI_ACCESS_REQUEST_TOO_SOON' })
  ask(
    @JwtUser() user: AuthUser,
    @Param('athleteId', ParseIntPipe) athleteId: number,
  ): Promise<{ askedAt: string }> {
    return this.aiAccess.ask(user.userId, athleteId);
  }
}
