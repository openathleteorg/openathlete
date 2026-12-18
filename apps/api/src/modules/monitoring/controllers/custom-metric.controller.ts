import { ZodValidationPipe } from 'nestjs-zod';

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  AthleteCustomMetricDto,
  CreateCustomMetricDto,
  CustomMetricDto,
  SaveCustomMetricValueDto,
  UpdateCustomMetricDto,
  createCustomMetricDtoSchema,
  saveCustomMetricValueDtoSchema,
  updateCustomMetricDtoSchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { CustomMetricService } from '../services/custom-metric.service';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const parseDate = (date: string) => {
  if (!DATE_PATTERN.test(date)) throw new BadRequestException();
  return date;
};

@ApiTags('Coach')
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@ApiBearerAuth()
@Controller('coach/custom-metrics')
export class CustomMetricController {
  constructor(private readonly customMetrics: CustomMetricService) {}

  @Get()
  @ApiOperation({ summary: "The coach's own measurements, archived ones last" })
  @ApiResponse({
    status: 200,
    description: 'Measurements with their value count',
  })
  list(@JwtUser() user: AuthUser): Promise<CustomMetricDto[]> {
    return this.customMetrics.list(user.userId);
  }

  @Post()
  @ApiOperation({ summary: 'Define a measurement (coach tool)' })
  @ApiResponse({ status: 201, description: 'The new measurement' })
  @ApiResponse({ status: 403, description: 'FEATURE_LOCKED' })
  create(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(createCustomMetricDtoSchema))
    body: CreateCustomMetricDto,
  ): Promise<CustomMetricDto> {
    return this.customMetrics.create(user.userId, body);
  }

  @Patch(':customMetricId')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Change or archive a measurement',
    description: 'Archiving is always allowed; other changes are a coach tool.',
  })
  @ApiParam({ name: 'customMetricId', type: Number })
  @ApiResponse({ status: 204, description: 'Saved' })
  update(
    @JwtUser() user: AuthUser,
    @Param('customMetricId', ParseIntPipe) customMetricId: number,
    @Body(new ZodValidationPipe(updateCustomMetricDtoSchema))
    body: UpdateCustomMetricDto,
  ): Promise<void> {
    return this.customMetrics.update(user.userId, customMetricId, body);
  }

  @Delete(':customMetricId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a measurement and all its values' })
  @ApiParam({ name: 'customMetricId', type: Number })
  @ApiResponse({ status: 204, description: 'Deleted' })
  remove(
    @JwtUser() user: AuthUser,
    @Param('customMetricId', ParseIntPipe) customMetricId: number,
  ): Promise<void> {
    return this.customMetrics.remove(user.userId, customMetricId);
  }

  @Put(':customMetricId/athletes/:athleteId/values')
  @HttpCode(204)
  @ApiOperation({ summary: "Save one day's value for an athlete" })
  @ApiResponse({ status: 204, description: 'Saved' })
  @ApiResponse({
    status: 404,
    description: 'Not a measurement or athlete of the coach',
  })
  saveValue(
    @JwtUser() user: AuthUser,
    @Param('customMetricId', ParseIntPipe) customMetricId: number,
    @Param('athleteId', ParseIntPipe) athleteId: number,
    @Body(new ZodValidationPipe(saveCustomMetricValueDtoSchema))
    body: SaveCustomMetricValueDto,
  ): Promise<void> {
    return this.customMetrics.saveValue(
      user.userId,
      customMetricId,
      athleteId,
      body,
    );
  }

  @Delete(':customMetricId/athletes/:athleteId/values/:date')
  @HttpCode(204)
  @ApiOperation({ summary: "Delete one day's value for an athlete" })
  @ApiResponse({ status: 204, description: 'Deleted' })
  deleteValue(
    @JwtUser() user: AuthUser,
    @Param('customMetricId', ParseIntPipe) customMetricId: number,
    @Param('athleteId', ParseIntPipe) athleteId: number,
    @Param('date') date: string,
  ): Promise<void> {
    return this.customMetrics.deleteValue(
      user.userId,
      customMetricId,
      athleteId,
      parseDate(date),
    );
  }
}

@ApiTags('Athlete')
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@ApiBearerAuth()
@Controller('athlete/custom-metrics')
export class AthleteCustomMetricController {
  constructor(private readonly customMetrics: CustomMetricService) {}

  private athleteId(user: AuthUser): number {
    const athleteId = user.athlete?.athleteId;
    if (!athleteId) throw new ForbiddenException();
    return athleteId;
  }

  @Get()
  @ApiOperation({
    summary: "The athlete's measurements defined by their coaches",
  })
  @ApiResponse({ status: 200, description: 'Measurements with their values' })
  list(@JwtUser() user: AuthUser): Promise<AthleteCustomMetricDto[]> {
    return this.customMetrics.forAthlete(this.athleteId(user));
  }

  @Put(':customMetricId/values')
  @HttpCode(204)
  @ApiOperation({ summary: 'Log a value of a measurement the coach opened' })
  @ApiResponse({ status: 204, description: 'Saved' })
  saveValue(
    @JwtUser() user: AuthUser,
    @Param('customMetricId', ParseIntPipe) customMetricId: number,
    @Body(new ZodValidationPipe(saveCustomMetricValueDtoSchema))
    body: SaveCustomMetricValueDto,
  ): Promise<void> {
    return this.customMetrics.saveOwnValue(
      user.userId,
      this.athleteId(user),
      customMetricId,
      body,
    );
  }

  @Delete(':customMetricId/values/:date')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a logged value' })
  @ApiResponse({ status: 204, description: 'Deleted' })
  deleteValue(
    @JwtUser() user: AuthUser,
    @Param('customMetricId', ParseIntPipe) customMetricId: number,
    @Param('date') date: string,
  ): Promise<void> {
    return this.customMetrics.deleteOwnValue(
      this.athleteId(user),
      customMetricId,
      parseDate(date),
    );
  }
}
