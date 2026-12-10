import { ZodValidationPipe } from 'nestjs-zod';

import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  CoachSearchRequest,
  CoachSearchRequestDto,
  coachSearchRequestDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { CoachSearchService } from './coach-search.service';

@ApiTags('Coach search')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('coach-search')
export class CoachSearchController {
  constructor(private readonly coachSearch: CoachSearchService) {}

  @Get()
  @ApiOperation({
    summary: "The user's coach search request",
    description: 'The last request sent, or an empty body when none was.',
  })
  @ApiResponse({ status: 200, description: 'The request, or nothing' })
  get(@JwtUser() user: AuthUser): Promise<CoachSearchRequest | null> {
    return this.coachSearch.get(user.userId);
  }

  @Put()
  @Throttle(RATE_LIMITS.publicWrite)
  @ApiOperation({
    summary: "Tell the instance's team the user is looking for a coach",
    description:
      "Saves the request, replacing an earlier one, and emails it with the user's name and email to COACH_SEARCH_NOTIFY_EMAIL, so the team can answer.",
  })
  @ApiResponse({ status: 200, description: 'The saved request' })
  @ApiResponse({ status: 400, description: 'Invalid choices or text' })
  @ApiResponse({
    status: 503,
    description: 'COACH_SEARCH_NOTIFY_EMAIL is not set on this instance',
  })
  submit(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(coachSearchRequestDtoSchema))
    body: CoachSearchRequestDto,
  ): Promise<CoachSearchRequest> {
    return this.coachSearch.submit(user.userId, body);
  }
}
