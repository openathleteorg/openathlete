import { ZodValidationPipe } from 'nestjs-zod';

import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { SportType } from '@openathlete/database';
import {
  Feature,
  GetStatisticsDurabilityQueryDto,
  GetStatisticsFiltersQueryDto,
  GetStatisticsOverviewQueryDto,
  GetStatisticsSectionQueryDto,
  GetStatisticsTrendsQueryDto,
  GetTrainingCheckQueryDto,
  LabResponse,
  getStatisticsDurabilityQuerySchema,
  getStatisticsFiltersQuerySchema,
  getStatisticsOverviewQuerySchema,
  getStatisticsSectionQuerySchema,
  getStatisticsTrendsQuerySchema,
  getTrainingCheckQuerySchema,
  statisticsGranularity,
} from '@openathlete/shared';

import { UserTypeGuard } from 'src/modules/auth';
import { AuthUser, JwtUser } from 'src/modules/auth/decorators/user.decorator';
import { RequireFeature } from 'src/modules/subscription/decorators/require-feature.decorator';
import { FeatureAccessGuard } from 'src/modules/subscription/guards/feature-access.guard';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { LabTeaserService } from '../services/lab-teaser.service';
import { StatisticsService } from '../services/statistics.service';
import { TileExplorerService } from '../services/tile-explorer.service';
import { TrainingCheckService } from '../services/training-check.service';

@ApiTags('Statistics')
@Controller('statistics')
export class StatisticsController {
  constructor(
    private statisticsService: StatisticsService,
    private features: FeatureAccessService,
    private labTeaser: LabTeaserService,
    private trainingCheck: TrainingCheckService,
    private tileExplorer: TileExplorerService,
  ) {}

  /**
   * The Lab's data for those who have it; for the others, one real figure
   * (the teaser), never the full data hidden by the app. Apps released
   * before the teaser do not send lab=1 and get an empty answer of the
   * usual shape instead, which they draw as "no data" rather than break on.
   */
  private async lab<T>(
    user: AuthUser,
    query: GetStatisticsTrendsQueryDto,
    knowsTeaser: string | undefined,
    read: () => Promise<T>,
    empty: () => T,
  ): Promise<LabResponse<T>> {
    if (await this.features.can(user.userId, Feature.LAB)) return read();
    if (knowsTeaser !== '1') return empty();
    return {
      locked: true,
      teaser: await this.labTeaser.teaser(user, query),
    };
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('filters')
  @ApiOperation({
    summary: 'Sports and first activity of an athlete',
    description:
      'What the statistics page offers as filters: the sports of the athlete, the most practised first, and the date of their first activity.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getFilters(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsFiltersQuerySchema))
    query: GetStatisticsFiltersQueryDto,
  ) {
    return this.statisticsService.getFilters(user, query.athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('overview')
  @ApiOperation({
    summary: 'Totals of a period',
    description:
      'Time in motion, distance, elevation gain, activity count and TRIMP load of a period, overall and by sport, and the totals of a period to compare with.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType, required: false })
  @ApiQuery({
    name: 'group',
    enum: ['RUNNING', 'CYCLING', 'SKIING'],
    required: false,
  })
  @ApiQuery({
    name: 'compareFrom',
    type: String,
    format: 'date-time',
    required: false,
  })
  @ApiQuery({
    name: 'compareTo',
    type: String,
    format: 'date-time',
    required: false,
  })
  @ApiResponse({ status: 400, description: 'Invalid period' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getOverview(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsOverviewQuerySchema))
    query: GetStatisticsOverviewQueryDto,
  ) {
    return this.statisticsService.getOverview(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('volume')
  @ApiOperation({
    summary: 'Volume of a period, bucket by bucket',
    description:
      "Time in motion, distance, elevation gain and activity count by sport, by day, week or month depending on the period. Buckets follow the athlete's calendar; empty ones are included, and those the period cuts or that are still running are marked partial.",
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType, required: false })
  @ApiQuery({
    name: 'group',
    enum: ['RUNNING', 'CYCLING', 'SKIING'],
    required: false,
  })
  @ApiResponse({ status: 400, description: 'Invalid period' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getVolume(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsSectionQuerySchema))
    query: GetStatisticsSectionQueryDto,
  ) {
    return this.statisticsService.getVolume(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('days')
  @ApiOperation({
    summary: 'Active days of a period',
    description:
      "Time in motion, distance, elevation gain and activity count of each day with an activity, on the athlete's calendar.",
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType, required: false })
  @ApiQuery({
    name: 'group',
    enum: ['RUNNING', 'CYCLING', 'SKIING'],
    required: false,
  })
  @ApiResponse({ status: 400, description: 'Invalid period' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getDays(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsSectionQuerySchema))
    query: GetStatisticsSectionQueryDto,
  ) {
    return this.statisticsService.getDays(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('intensity')
  @ApiOperation({
    summary: 'Time in the intensity domains',
    description:
      "Seconds below, between and above the two thresholds, from the athlete's heart rate zones, bucket by bucket, with efficiency and aerobic decoupling on steady outings.",
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType, required: false })
  @ApiQuery({
    name: 'group',
    enum: ['RUNNING', 'CYCLING', 'SKIING'],
    required: false,
  })
  @ApiResponse({ status: 400, description: 'Invalid period' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getIntensity(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsSectionQuerySchema))
    query: GetStatisticsSectionQueryDto,
  ) {
    return this.statisticsService.getIntensity(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('long-runs')
  @ApiOperation({
    summary: 'Runs well beyond the usual longest',
    description:
      'Runs of the period over 10% longer than the longest of the 30 days before them.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiResponse({ status: 400, description: 'Invalid period' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getLongRuns(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsSectionQuerySchema))
    query: GetStatisticsSectionQueryDto,
  ) {
    return this.statisticsService.getLongRuns(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('terrain')
  @ApiOperation({
    summary: 'Vertical speed by slope',
    description:
      'Median vertical speed and its middle half by percent of slope, read on the activities of a sport, and the metres climbed and descended by class of slope.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType })
  @ApiResponse({ status: 400, description: 'Invalid period or sport' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getTerrain(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsTrendsQuerySchema))
    query: GetStatisticsTrendsQueryDto,
    @Query('lab') lab?: string,
  ) {
    return this.lab(
      user,
      query,
      lab,
      () => this.statisticsService.getTerrain(user, query),
      () => ({ bins: [], classes: [] }),
    );
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('cardiac-cost')
  @ApiOperation({
    summary: 'Heart rate by speed or power',
    description:
      'Median heart rate and its middle half at each band of grade adjusted speed, or of power on a bike.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType })
  @ApiResponse({ status: 400, description: 'Invalid period or sport' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getCardiacCost(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsTrendsQuerySchema))
    query: GetStatisticsTrendsQueryDto,
    @Query('lab') lab?: string,
  ) {
    return this.lab(
      user,
      query,
      lab,
      () => this.statisticsService.getCardiacCost(user, query),
      () => ({ unit: 'speed' as const, bins: [] }),
    );
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard, FeatureAccessGuard)
  @RequireFeature(Feature.TRAINING_CHECK)
  @ApiBearerAuth()
  @Get('check')
  @ApiOperation({
    summary: 'Training check of a runner',
    description:
      'Is a runner getting fitter? Heart rate at the same output on the flat stretches of the runs (running power when nearly every run has it, else grade-adjusted speed), over the last six weeks against the six before: each run of both windows against the usual heart rate at its outputs, the change between the windows and what it is uncertain by. The status is BETTER or WORSE only when the change is worthwhile and a random deal of the same runs reaches it less than once in twenty, OPEN with fewer than six runs in a window, SAME otherwise. Heat raises heart rate at the same output: two windows across a change of season differ for that reason too.',
  })
  @ApiQuery({
    name: 'athleteId',
    type: Number,
    required: false,
    description: 'Absent: the athlete asking',
  })
  @ApiResponse({ status: 400, description: 'Invalid athlete id' })
  @ApiResponse({
    status: 403,
    description:
      'Not allowed to read the athlete, or FEATURE_LOCKED during the early access',
  })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getCheck(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getTrainingCheckQuerySchema))
    { athleteId }: GetTrainingCheckQueryDto,
  ) {
    return this.trainingCheck.getCheck(user, athleteId);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('efficiency')
  @ApiOperation({
    summary: 'Efficiency of each run',
    description:
      'Per run of the period, oldest first: the efficiency factor of grade-adjusted pace and of power, and the decoupling (Friel), running effectiveness on the flat stretches with the weight of the day (Coggan), and whether the run was steady and aerobic, the runs these figures compare best on. Runs only, of the chosen sport or, without one, road, trail and treadmill runs together; power figures need a running power meter, running effectiveness a weight.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType, required: false })
  @ApiQuery({
    name: 'group',
    enum: ['RUNNING', 'CYCLING', 'SKIING'],
    required: false,
  })
  @ApiResponse({ status: 400, description: 'Invalid period or sport' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getEfficiency(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsSectionQuerySchema))
    query: GetStatisticsSectionQueryDto,
  ) {
    return this.statisticsService.getEfficiency(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard, FeatureAccessGuard)
  @RequireFeature(Feature.ACTIVITY_MAPS)
  @ApiBearerAuth()
  @Get('tiles')
  @ApiOperation({
    summary: 'Tile explorer: the map tiles visited',
    description:
      "The tiles of OpenStreetMap's grid at zoom 14 the athlete's recordings went through, whenever it was, as keys (x * 16384 + y): all of them, those first visited in the period, the largest square without a gap, the largest cluster of tiles whose four neighbours are visited, and the new tiles of each year. The sport narrows all of it. Virtual outings visit no tile. `pending` counts the recordings not read yet: asking queues their reading. With many left, `preparing` is true and the rest empty.",
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType, required: false })
  @ApiQuery({
    name: 'group',
    enum: ['RUNNING', 'CYCLING', 'SKIING'],
    required: false,
  })
  @ApiResponse({ status: 400, description: 'Invalid period or sport' })
  @ApiResponse({
    status: 403,
    description:
      'Not allowed to read the athlete, or FEATURE_LOCKED during the early access',
  })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getTiles(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsSectionQuerySchema))
    query: GetStatisticsSectionQueryDto,
  ) {
    return this.tileExplorer.getTiles(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard, FeatureAccessGuard)
  @RequireFeature(Feature.ACTIVITY_MAPS)
  @ApiBearerAuth()
  @Get('heatmap')
  @ApiOperation({
    summary: 'Heatmap: the recordings of the period as lines',
    description:
      "The athlete's recordings of the period as simplified lines, oldest first: Google's encoded polyline format (5 decimals), one line per stretch without a gap of more than 500 m, separated by spaces. Points closer than 12 m to the line are dropped. The sport narrows them. Virtual outings have no line. The latest ones only when the period holds too many (`total` counts them all). `pending` counts the recordings of the period not read yet: asking queues their reading. With many left, `preparing` is true and the rest empty.",
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType, required: false })
  @ApiQuery({
    name: 'group',
    enum: ['RUNNING', 'CYCLING', 'SKIING'],
    required: false,
  })
  @ApiResponse({ status: 400, description: 'Invalid period or sport' })
  @ApiResponse({
    status: 403,
    description:
      'Not the athlete themself (a coach is refused too: the lines show where outings start), or FEATURE_LOCKED during the early access',
  })
  getHeatmap(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsSectionQuerySchema))
    query: GetStatisticsSectionQueryDto,
  ) {
    return this.tileExplorer.getHeatmap(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('durability')
  @ApiOperation({
    summary: 'How efforts hold over time',
    description:
      'Drift of output and heart rate between the first and last third of outings of an hour or more, by their length.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType })
  @ApiQuery({
    name: 'groundContact',
    enum: ['1'],
    required: false,
    description: 'Send 1 to also receive the ground contact time drift of runs',
  })
  @ApiResponse({ status: 400, description: 'Invalid period or sport' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getDurability(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsDurabilityQuerySchema))
    query: GetStatisticsDurabilityQueryDto,
    @Query('lab') lab?: string,
  ) {
    return this.lab(
      user,
      query,
      lab,
      () => this.statisticsService.getDurability(user, query),
      () => ({ series: [], outings: [] }),
    );
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('recovery')
  @ApiOperation({
    summary: 'Wellness measures of a period',
    description:
      'Heart rate variability, resting heart rate and sleep, day by day, with the week before the period for rolling means.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiResponse({ status: 400, description: 'Invalid period' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getRecovery(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsSectionQuerySchema))
    query: GetStatisticsSectionQueryDto,
  ) {
    return this.statisticsService.getRecovery(user, query);
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('trends')
  @ApiOperation({
    summary: "How a sport's averages evolve",
    description:
      'Distance and elevation per activity, and speed, grade adjusted speed, heart rate, cadence and power averaged over time in motion, bucket by bucket. Averages only mean something within a sport, so the sport is required.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType })
  @ApiResponse({ status: 400, description: 'Invalid period or sport' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getTrends(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsTrendsQuerySchema))
    query: GetStatisticsTrendsQueryDto,
    @Query('lab') lab?: string,
  ) {
    return this.lab(
      user,
      query,
      lab,
      () => this.statisticsService.getTrends(user, query),
      () => ({
        granularity: statisticsGranularity(query.from, query.to),
        buckets: [],
      }),
    );
  }

  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('load')
  @ApiOperation({
    summary: 'Load and form of a period',
    description:
      'TRIMP load, session RPE, fitness (CTL), fatigue (ATL) and form (TSB), by day, or by week on periods over 400 days, of one sport or all of them. Without a sport, a period reaching today goes on six weeks over the planned sessions.',
  })
  @ApiQuery({ name: 'athleteId', type: Number })
  @ApiQuery({ name: 'from', type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', type: String, format: 'date-time' })
  @ApiQuery({ name: 'sport', enum: SportType, required: false })
  @ApiQuery({
    name: 'group',
    enum: ['RUNNING', 'CYCLING', 'SKIING'],
    required: false,
  })
  @ApiResponse({ status: 400, description: 'Invalid period' })
  @ApiResponse({ status: 403, description: 'Not allowed to read the athlete' })
  @ApiResponse({ status: 404, description: 'Athlete not found' })
  getLoad(
    @JwtUser() user: AuthUser,
    @Query(new ZodValidationPipe(getStatisticsSectionQuerySchema))
    query: GetStatisticsSectionQueryDto,
  ) {
    return this.statisticsService.getLoad(user, query);
  }
}
