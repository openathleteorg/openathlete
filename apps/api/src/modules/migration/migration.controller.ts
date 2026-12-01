import { ZodValidationPipe } from 'nestjs-zod';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import {
  type CreateMigrationImportDto,
  MAX_MIGRATION_UPLOAD_BYTES,
  MAX_MIGRATION_UPLOAD_FILES,
  createMigrationImportSchema,
} from '@openathlete/shared';

import { AuthUser, JwtUser } from '../auth/decorators/user.decorator';
import { UserTypeGuard } from '../auth/guards/user-type.guard';
import { MigrationService } from './migration.service';

/** What multer gives for a file it wrote to disk */
interface DiskUpload {
  originalname: string;
  path: string;
  size: number;
}

@ApiTags('Migration')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@Controller('migration/imports')
export class MigrationController {
  constructor(private readonly migration: MigrationService) {}

  @Post()
  @ApiOperation({
    summary: 'Upload an export from another platform',
    description:
      'Multipart `files` (up to 20 files, 512 MB in all: zips, workout files .zwo .fit .erg .mrc, CSV) with `source`, and `athleteId` for a coach importing for an athlete, or `libraryOnly`. The export is read in the background; the import waits for confirmation once its preview is ready.',
  })
  @ApiResponse({ status: 201, description: 'Uploaded, analysis queued' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FilesInterceptor('files', MAX_MIGRATION_UPLOAD_FILES, {
      // On disk, not in memory: an export can weigh hundreds of MB
      dest: tmpdir(),
      limits: {
        fileSize: MAX_MIGRATION_UPLOAD_BYTES,
        files: MAX_MIGRATION_UPLOAD_FILES,
        fields: 6,
      },
    }),
  )
  async create(
    @JwtUser() user: AuthUser,
    @UploadedFiles() files: DiskUpload[] | undefined,
    @Body(new ZodValidationPipe(createMigrationImportSchema))
    body: CreateMigrationImportDto,
  ) {
    const uploads = (files ?? []).map((file) => ({
      name: Buffer.from(file.originalname, 'latin1').toString('utf8'),
      path: file.path,
      size: file.size,
    }));
    try {
      return await this.migration.create(user, body, uploads);
    } finally {
      await Promise.all(uploads.map((file) => rm(file.path, { force: true })));
    }
  }

  @Get()
  @ApiOperation({ summary: "The user's imports, newest first" })
  list(@JwtUser() user: AuthUser) {
    return this.migration.list(user);
  }

  @Get(':migrationImportId')
  @ApiOperation({ summary: 'One import, with its preview or report' })
  get(
    @JwtUser() user: AuthUser,
    @Param('migrationImportId', ParseIntPipe) migrationImportId: number,
  ) {
    return this.migration.get(user, migrationImportId);
  }

  @Post(':migrationImportId/confirm')
  @ApiOperation({ summary: 'Import what the preview showed' })
  @ApiResponse({ status: 409, description: 'The preview is not ready' })
  confirm(
    @JwtUser() user: AuthUser,
    @Param('migrationImportId', ParseIntPipe) migrationImportId: number,
  ) {
    return this.migration.confirm(user, migrationImportId);
  }

  @Post(':migrationImportId/undo')
  @ApiOperation({
    summary: 'Remove everything the import created, and nothing else',
  })
  undo(
    @JwtUser() user: AuthUser,
    @Param('migrationImportId', ParseIntPipe) migrationImportId: number,
  ) {
    return this.migration.undo(user, migrationImportId);
  }
}
