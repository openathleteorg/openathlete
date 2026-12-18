import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  AiInsightDto,
  LookupAiInsightQuery,
  RequestAiInsightDto,
  lookupAiInsightQuerySchema,
  requestAiInsightDtoSchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { AiInsightService } from '../insights/ai-insight.service';

@ApiTags('Agent')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('agent/ai/insights')
export class AiInsightController {
  constructor(private readonly insights: AiInsightService) {}

  @Post()
  @ApiOperation({
    summary: 'Ask for an AI insight',
    description:
      "Returns the insight kept for the subject (a week, a session, an athlete), or starts writing one in the background: poll GET /agent/ai/insights/:id until its status is READY or FAILED. Kinds: weekly review, explanation of a planned session, digest of an athlete, draft of a reply to a session's feedback, suggested coach notes, import of a plan from text or a picture, answer to a coach's question about one of their athletes (read-only tools over that athlete's data). Runs on the user's own AI key and model (Settings > AI), or on the instance keys when their plan includes AI. Nothing is ever sent or saved in the calendar by an insight.",
  })
  @ApiResponse({ status: 201, description: 'The insight, pending or ready' })
  @ApiResponse({
    status: 403,
    description:
      'FEATURE_LOCKED, AI_NOT_CONFIGURED, AI_HOSTED_QUOTA_EXCEEDED, AI_CONSENT_REQUIRED or AI_ATHLETE_CONSENT_REQUIRED',
  })
  request(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(requestAiInsightDtoSchema))
    dto: RequestAiInsightDto,
  ): Promise<AiInsightDto> {
    return this.insights.request(user, dto);
  }

  @Get('lookup')
  @ApiOperation({
    summary: 'The insight kept for a subject',
    description:
      'Returns the insight already written (or being written) for a subject, or null, without starting one.',
  })
  @ApiResponse({ status: 200, description: 'The insight, or null' })
  lookup(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(lookupAiInsightQuerySchema))
    query: LookupAiInsightQuery,
  ): Promise<AiInsightDto | null> {
    return this.insights.lookup(user, query);
  }

  @Get(':aiInsightId')
  @ApiOperation({ summary: 'An insight of the user, to follow its writing' })
  @ApiResponse({ status: 200, description: 'The insight' })
  @ApiResponse({ status: 404, description: 'Not found, or not theirs' })
  get(
    @JwtUser() user: AuthUser,
    @Param('aiInsightId', ParseIntPipe) aiInsightId: number,
  ): Promise<AiInsightDto> {
    return this.insights.get(user, aiInsightId);
  }
}
