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
  CoachAssistantAnswer,
  CoachAssistantAskDto,
  Feature,
  coachAssistantAskDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { RequireFeature } from 'src/modules/subscription/decorators/require-feature.decorator';
import { FeatureAccessGuard } from 'src/modules/subscription/guards/feature-access.guard';

import { CoachAssistantService } from '../services/coach-assistant.service';

@ApiTags('Agent')
@Controller('agent/ai/coach-assistant')
export class CoachAssistantController {
  constructor(private readonly assistant: CoachAssistantService) {}

  @UseGuards(AuthGuard('jwt'), UserTypeGuard, FeatureAccessGuard)
  @RequireFeature(Feature.COACH_ASSISTANT)
  @ApiBearerAuth()
  @Throttle(RATE_LIMITS.coachAssistant)
  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Ask the AI about one of your athletes',
    description:
      "Answers a coach's question about an athlete they coach, from the athlete's data read through the MCP server's read-only tools (profile, zones, metrics, training load, calendar, activities, records, questionnaire answers, the coach's notes on them), in at most six model steps. It changes nothing and stores nothing: the app sends the whole conversation with each question. Runs on the coach's own AI key and model (Settings > AI), or on the instance keys when their plan includes AI, and only if the athlete allowed their data to be sent to AI providers.",
  })
  @ApiResponse({
    status: 200,
    description: 'The answer, with the data tools it read',
  })
  @ApiResponse({ status: 400, description: 'Invalid conversation' })
  @ApiResponse({
    status: 403,
    description:
      'FEATURE_LOCKED (early access), AI_NOT_CONFIGURED, AI_HOSTED_QUOTA_EXCEEDED, AI_CONSENT_REQUIRED (the coach) or AI_ATHLETE_CONSENT_REQUIRED (the athlete)',
  })
  @ApiResponse({
    status: 404,
    description: 'Not an athlete the user coaches',
  })
  @ApiResponse({
    status: 422,
    description:
      'The AI provider failed: AI_CREDENTIAL_REJECTED, AI_QUOTA_EXCEEDED or AI_PROVIDER_ERROR',
  })
  ask(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(coachAssistantAskDtoSchema))
    dto: CoachAssistantAskDto,
  ): Promise<CoachAssistantAnswer> {
    return this.assistant.ask(user, dto);
  }
}
