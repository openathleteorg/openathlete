import { ZodValidationPipe } from 'nestjs-zod';

import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  Feature,
  type WorldBadgeDto,
  type WorldBadgeResult,
  type WorldCreditDto,
  type WorldCreditResult,
  type WorldEffortDto,
  type WorldEffortResult,
  type WorldLeaderboard,
  type WorldNameDto,
  type WorldProgress,
  type WorldPurchaseDto,
  type WorldStartDto,
  worldBadgeDtoSchema,
  worldCreditDtoSchema,
  worldEffortDtoSchema,
  worldLeaderboardQuerySchema,
  worldNameDtoSchema,
  worldPurchaseDtoSchema,
  worldStartDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser } from 'src/modules/auth/decorators';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { RequireFeature } from '../../subscription/decorators/require-feature.decorator';
import { FeatureAccessGuard } from '../../subscription/guards/feature-access.guard';
import { WorldProgressService } from '../services/world-progress.service';

@ApiTags('World')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), FeatureAccessGuard)
@RequireFeature(Feature.WORLD)
@Controller('world')
export class WorldProgressController {
  constructor(private readonly world: WorldProgressService) {}

  @Get('progress')
  @ApiOperation({
    summary: "The rider's World progress",
    description: 'Sparks, the items owned and the routes ridden in full.',
  })
  @ApiResponse({ status: 200 })
  progress(@JwtUser() user: AuthUser): Promise<WorldProgress> {
    return this.world.progress(user.userId);
  }

  @Post('progress/start')
  @Throttle(RATE_LIMITS.worldProgress)
  @ApiOperation({
    summary: 'Set up World progress on the first visit',
    description:
      'Creates the wallet with the welcome Sparks and keeps what the rider already wears, one item per kind. Does nothing once done.',
  })
  @ApiResponse({ status: 201 })
  start(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(worldStartDtoSchema)) body: WorldStartDto,
  ): Promise<WorldProgress> {
    return this.world.start(user.userId, body.wearing);
  }

  @Post('name')
  @Throttle(RATE_LIMITS.worldProgress)
  @ApiOperation({
    summary: 'Choose the name shown to the other riders',
    description:
      'On the road and the leaderboards, in place of the first name and the initial of the last. Null goes back to that default.',
  })
  @ApiResponse({ status: 201 })
  rename(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(worldNameDtoSchema)) body: WorldNameDto,
  ): Promise<WorldProgress> {
    return this.world.rename(user.userId, body.nickname);
  }

  @Post('sparks')
  @Throttle(RATE_LIMITS.worldProgress)
  @ApiOperation({
    summary: 'Credit the Sparks earned riding',
    description:
      "Credited up to what the time since the last credit can have earned at most (15 a minute, 30 minutes at most). The riding time, distance and climbing sent with it count toward the week's streak and challenges, held to what that time allows; goals reached are paid at once and listed.",
  })
  @ApiResponse({ status: 201 })
  credit(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(worldCreditDtoSchema)) body: WorldCreditDto,
  ): Promise<WorldCreditResult> {
    return this.world.credit(user.userId, body);
  }

  @Get('leaderboards')
  @ApiOperation({
    summary: 'Leaderboards of segments',
    description:
      "For each segment: the riders' bests, the player's best and rank, the podium and the riders around the player.",
  })
  @ApiResponse({ status: 200 })
  leaderboards(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(worldLeaderboardQuerySchema))
    query: { segmentIds: string[] },
  ): Promise<WorldLeaderboard[]> {
    return this.world.leaderboards(user.userId, query.segmentIds);
  }

  @Post('efforts')
  @Throttle(RATE_LIMITS.worldProgress)
  @ApiOperation({
    summary: 'Record a segment ridden',
    description:
      'Kept when it is a time a rider could ride; a personal record earns Sparks. Returns the rank before and now.',
  })
  @ApiResponse({ status: 201 })
  @ApiResponse({ status: 422, description: 'Implausible time' })
  effort(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(worldEffortDtoSchema)) body: WorldEffortDto,
  ): Promise<WorldEffortResult> {
    return this.world.effort(user.userId, body);
  }

  @Post('badges')
  @Throttle(RATE_LIMITS.worldProgress)
  @ApiOperation({
    summary: "Claim a route's badge",
    description: 'Once per route ridden in full; the first time earns Sparks.',
  })
  @ApiResponse({ status: 201 })
  badge(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(worldBadgeDtoSchema)) body: WorldBadgeDto,
  ): Promise<WorldBadgeResult> {
    return this.world.badge(user.userId, body);
  }

  @Post('shop/purchase')
  @Throttle(RATE_LIMITS.worldProgress)
  @ApiOperation({
    summary: 'Buy an item of the World shop with Sparks',
  })
  @ApiResponse({ status: 201 })
  @ApiResponse({ status: 409, description: 'Owned, or not enough Sparks' })
  purchase(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(worldPurchaseDtoSchema)) body: WorldPurchaseDto,
  ): Promise<WorldProgress> {
    return this.world.purchase(user.userId, body.itemId);
  }
}
