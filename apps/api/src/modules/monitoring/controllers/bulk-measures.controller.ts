import { ZodValidationPipe } from 'nestjs-zod';

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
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
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  BulkLatestDto,
  BulkMeasuresResultDto,
  MAX_BULK_KEYS,
  SaveBulkMeasuresDto,
  bulkMeasureKeySchema,
  saveBulkMeasuresDtoSchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { BulkMeasuresService } from '../services/bulk-measures.service';

@ApiTags('Metric')
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@ApiBearerAuth()
@Controller('metric/bulk')
export class BulkMeasuresController {
  constructor(private readonly bulk: BulkMeasuresService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: "A coach's measurements for several athletes at once",
    description:
      'Every cell is checked on its own (an athlete the coach follows, a measure of theirs, a value a device imported), then the accepted ones are written in one transaction. Returns each cell’s status and the batch to undo.',
  })
  @ApiResponse({ status: 200, description: 'Status of each cell' })
  @ApiResponse({ status: 403, description: 'FEATURE_LOCKED' })
  save(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(saveBulkMeasuresDtoSchema))
    body: SaveBulkMeasuresDto,
  ): Promise<BulkMeasuresResultDto> {
    return this.bulk.save(user, body);
  }

  @Post(':batchId/undo')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Undo a bulk entry',
    description:
      'Puts back what each cell replaced, unless it changed since. Calling it again changes nothing.',
  })
  @ApiResponse({ status: 200, description: 'Values put back' })
  @ApiResponse({ status: 400, description: 'UNDO_EXPIRED' })
  undo(
    @JwtUser() user: AuthUser,
    @Param('batchId', ParseIntPipe) batchId: number,
  ): Promise<{ restored: number }> {
    return this.bulk.undo(user.userId, batchId);
  }

  @Get('latest')
  @ApiOperation({
    summary: 'Latest value of each measure, for the athletes the coach follows',
  })
  @ApiQuery({ name: 'keys', description: 'Comma-separated: WEIGHT,custom:4' })
  @ApiResponse({ status: 200, description: 'By athlete, then by measure' })
  latest(
    @JwtUser() user: AuthUser,
    @Query('keys') keys = '',
  ): Promise<BulkLatestDto> {
    const list = keys.split(',').filter(Boolean);
    if (
      list.length > MAX_BULK_KEYS ||
      list.some((key) => !bulkMeasureKeySchema.safeParse(key).success)
    ) {
      throw new BadRequestException();
    }
    return this.bulk.latest(user.userId, list);
  }
}
