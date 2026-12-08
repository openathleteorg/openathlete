import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import {
  Feature,
  type WorldStravaUploadDto,
  worldStravaUploadDtoSchema,
} from '@openathlete/shared';

import { RATE_LIMITS } from 'src/common/security/rate-limits';
import { JwtUser } from 'src/modules/auth/decorators';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';

import { RequireFeature } from '../../subscription/decorators/require-feature.decorator';
import { FeatureAccessGuard } from '../../subscription/guards/feature-access.guard';
import {
  MAX_WORLD_FIT_BYTES,
  type WorldFitFile,
  WorldStravaService,
} from '../services/world-strava.service';

@ApiTags('World')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), FeatureAccessGuard)
@RequireFeature(Feature.WORLD)
@Controller('world')
export class WorldStravaController {
  constructor(private readonly strava: WorldStravaService) {}

  @Post('strava')
  @Throttle(RATE_LIMITS.worldProgress)
  @ApiOperation({
    summary: 'Send a World ride to Strava',
    description:
      "Multipart `file` (the ride's FIT file, up to 5 MB) and `name`. Queues the upload to the rider's own Strava as a virtual ride; the same file is sent once.",
  })
  @ApiResponse({ status: 201, description: 'Queued' })
  @ApiResponse({ status: 400, description: 'FIT_INVALID' })
  @ApiResponse({
    status: 409,
    description:
      'STRAVA_WRITE_SCOPE_REQUIRED: Strava is not connected, or without the right to upload',
  })
  @ApiResponse({ status: 413, description: 'FIT_LIMIT' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_WORLD_FIT_BYTES, files: 1, fields: 1, parts: 3 },
    }),
  )
  send(
    @JwtUser() user: AuthUser,
    @UploadedFile() file: WorldFitFile | undefined,
    @Body(new ZodValidationPipe(worldStravaUploadDtoSchema))
    body: WorldStravaUploadDto,
  ) {
    return this.strava.send(user.userId, file, body.name);
  }
}
