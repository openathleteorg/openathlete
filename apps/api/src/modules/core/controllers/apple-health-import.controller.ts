import { ZodValidationPipe } from 'nestjs-zod';

import {
  Body,
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  ImportAppleHealthWorkoutDto,
  importAppleHealthWorkoutDtoSchema,
} from '@openathlete/shared';

import { AuthUser, JwtUser } from '../../auth/decorators/user.decorator';
import { AppleHealthAuthGuard } from '../../mcp/auth/apple-health-auth.guard';
import { MAX_MANUAL_FIT_BYTES } from '../helpers/manual-fit-import';
import {
  ManualFitFile,
  ManualFitImportService,
} from '../services/manual-fit-import.service';

/**
 * Apart from the file imports: only the iOS app sends workouts, never an
 * app connected through OAuth
 */
@ApiTags('Activities')
@ApiBearerAuth()
// The app's session, or the token of one of the user's devices
@UseGuards(AppleHealthAuthGuard)
@Controller('activity-import')
export class AppleHealthImportController {
  constructor(private readonly service: ManualFitImportService) {}

  @Post('apple-health')
  @ApiOperation({
    summary: 'Import an Apple Health workout',
    description:
      'Sent by the iOS app for each workout it reads from Apple Health. Multipart `file` (the workout written as TCX on the phone, same limits as TCX files), `name`, `sport` and `workoutId` (the HealthKit UUID). The activity is saved under the Apple Health connector and that id: the same workout again returns the existing activity. A copy of the workout already synced from another source (Strava, Garmin...) is refused with 409, as for files.',
  })
  @ApiResponse({ status: 201, description: 'Imported, or already imported' })
  @ApiResponse({
    status: 400,
    description: 'TCX_INVALID, TCX_NO_TIME or TCX_LIMIT',
  })
  @ApiResponse({ status: 403, description: 'No athlete profile' })
  @ApiResponse({
    status: 409,
    description:
      'TCX_DUPLICATE_TIME: the workout is already in the calendar from another source',
  })
  @ApiResponse({ status: 413, description: 'TCX_LIMIT: file too large' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_MANUAL_FIT_BYTES, files: 1, fields: 3, parts: 5 },
    }),
  )
  importAppleHealth(
    @JwtUser() user: AuthUser,
    @UploadedFile() file: ManualFitFile | undefined,
    @Body(new ZodValidationPipe(importAppleHealthWorkoutDtoSchema))
    body: ImportAppleHealthWorkoutDto,
  ) {
    return this.service.importAppleHealth(
      user,
      file,
      body.name,
      body.sport,
      body.workoutId,
    );
  }
}
