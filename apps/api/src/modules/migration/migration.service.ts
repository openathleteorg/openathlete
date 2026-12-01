import { Queue } from 'bullmq';

import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';

import {
  MigrationImport,
  MigrationSource,
  MigrationStatus,
  Prisma,
} from '@openathlete/database';
import {
  type CreateMigrationImportDto,
  MAX_MIGRATION_UPLOAD_BYTES,
  MAX_MIGRATION_UPLOAD_FILES,
  MIGRATION_SOURCE,
  MIGRATION_STATUS,
  type MigrationImportDto,
  type MigrationPreviewDto,
  type MigrationReportDto,
} from '@openathlete/shared';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import type { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { readMigration } from './adapters';
import { ArchiveTooLargeError } from './archive';
import {
  type KeptFile,
  MigrationFilesService,
  type UploadedTempFile,
  keptFilesOf,
} from './migration-files.service';
import {
  type ImportTarget,
  MigrationImporterService,
} from './migration-importer.service';

export const MIGRATION_QUEUE = 'migration';

export type MigrationJobData =
  | { kind: 'analyze'; migrationImportId: number }
  | { kind: 'import'; migrationImportId: number }
  | { kind: 'undo'; migrationImportId: number };

const DAY_MS = 24 * 3600 * 1000;
/**
 * How long uploads are kept: briefly once imported, longer when part of
 * them could not be read, for a maintainer to adapt the importer
 */
const KEEP_AFTER_DONE_MS = 7 * DAY_MS;
const KEEP_FOR_REVIEW_MS = 60 * DAY_MS;
const KEEP_UNCONFIRMED_MS = 30 * DAY_MS;

const USER_SELECT = {
  userId: true,
  email: true,
  athlete: { select: { athleteId: true } },
  coachAthletes: { select: { athleteId: true } },
  clubMemberships: { select: { clubId: true, role: true } },
} as const;

/** Raised to the error tracker, not to the user, when an export needs us */
export class MigrationNeedsReviewError extends Error {
  constructor(
    readonly migrationImportId: number,
    readonly source: MigrationSource,
    readonly unreadableCount: number,
  ) {
    super(
      `Migration import ${migrationImportId} (${source}): ${unreadableCount} file(s) could not be read`,
    );
    this.name = 'MigrationNeedsReviewError';
  }
}

@Injectable()
export class MigrationService {
  private readonly logger = new Logger(MigrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: MigrationFilesService,
    private readonly importer: MigrationImporterService,
    @InjectQueue(MIGRATION_QUEUE)
    private readonly queue: Queue<MigrationJobData>,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  async create(
    user: AuthUser,
    body: CreateMigrationImportDto,
    uploads: UploadedTempFile[],
  ): Promise<MigrationImportDto> {
    if (uploads.length === 0) {
      throw new BadRequestException('No file');
    }
    if (uploads.length > MAX_MIGRATION_UPLOAD_FILES) {
      throw new BadRequestException('Too many files');
    }
    const bytes = uploads.reduce((sum, file) => sum + file.size, 0);
    if (bytes > MAX_MIGRATION_UPLOAD_BYTES) {
      throw new BadRequestException('Upload too large');
    }
    const athleteId = body.libraryOnly
      ? null
      : this.targetAthlete(user, body.athleteId);

    const created = await this.prisma.migrationImport.create({
      data: {
        source: body.source as MigrationSource,
        userId: user.userId,
        athleteId,
        bytes,
        filesExpireAt: new Date(Date.now() + KEEP_UNCONFIRMED_MS),
      },
    });
    try {
      const kept = await this.files.keep(created.migrationImportId, uploads);
      const saved = await this.prisma.migrationImport.update({
        where: { migrationImportId: created.migrationImportId },
        data: { files: kept as unknown as Prisma.InputJsonValue },
      });
      await this.enqueue('analyze', saved.migrationImportId);
      return toDto(saved);
    } catch (error) {
      await this.prisma.migrationImport.delete({
        where: { migrationImportId: created.migrationImportId },
      });
      throw error;
    }
  }

  async list(user: AuthUser): Promise<MigrationImportDto[]> {
    const rows = await this.prisma.migrationImport.findMany({
      where: { userId: user.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map(toDto);
  }

  async get(user: AuthUser, migrationImportId: number) {
    return toDto(await this.own(user, migrationImportId));
  }

  /** The user read the preview and wants it imported */
  async confirm(user: AuthUser, migrationImportId: number) {
    const row = await this.own(user, migrationImportId);
    if (row.status !== MigrationStatus.READY) {
      throw new ConflictException(`The import is ${row.status}`);
    }
    const updated = await this.prisma.migrationImport.update({
      where: { migrationImportId },
      data: { status: MigrationStatus.IMPORTING },
    });
    await this.enqueue('import', migrationImportId);
    return toDto(updated);
  }

  async undo(user: AuthUser, migrationImportId: number) {
    const row = await this.own(user, migrationImportId);
    if (row.status !== MigrationStatus.DONE) {
      throw new ConflictException(`The import is ${row.status}`);
    }
    await this.enqueue('undo', migrationImportId);
    return toDto(row);
  }

  // --------------------------------------------------------------------
  // Jobs
  // --------------------------------------------------------------------

  async runJob(data: MigrationJobData): Promise<void> {
    switch (data.kind) {
      case 'analyze':
        return this.analyze(data.migrationImportId);
      case 'import':
        return this.runImport(data.migrationImportId);
      case 'undo':
        return this.runUndo(data.migrationImportId);
    }
  }

  /**
   * Reads the export and stores the preview. Run again by a maintainer
   * after adapting the importer: the preview then counts what is new.
   */
  async analyze(migrationImportId: number): Promise<void> {
    const row = await this.prisma.migrationImport.update({
      where: { migrationImportId },
      data: { status: MigrationStatus.ANALYZING, error: null },
    });
    try {
      const { bundle, target } = await this.load(row);
      const preview = await this.importer.preview(target, bundle);
      const readable =
        preview.templates.new +
        preview.templates.existing +
        preview.sessions.new +
        preview.sessions.existing +
        preview.metrics.new +
        preview.metrics.existing;
      const needsReview = preview.unreadableCount > 0;
      await this.prisma.migrationImport.update({
        where: { migrationImportId },
        data: {
          status:
            readable === 0 && needsReview
              ? MigrationStatus.NEEDS_REVIEW
              : MigrationStatus.READY,
          preview: preview as unknown as Prisma.InputJsonValue,
          filesExpireAt: new Date(
            Date.now() +
              (needsReview ? KEEP_FOR_REVIEW_MS : KEEP_UNCONFIRMED_MS),
          ),
        },
      });
      if (needsReview) this.alert(row, preview.unreadableCount);
    } catch (error) {
      await this.fail(row, error);
    }
  }

  private async runImport(migrationImportId: number): Promise<void> {
    const row = await this.prisma.migrationImport.findUniqueOrThrow({
      where: { migrationImportId },
    });
    try {
      const { bundle, target } = await this.load(row);
      const report = await this.importer.import(target, bundle);
      const needsReview = report.unreadableCount > 0;
      await this.prisma.migrationImport.update({
        where: { migrationImportId },
        data: {
          status: MigrationStatus.DONE,
          report: report as unknown as Prisma.InputJsonValue,
          completedAt: new Date(),
          filesExpireAt: new Date(
            Date.now() +
              (needsReview ? KEEP_FOR_REVIEW_MS : KEEP_AFTER_DONE_MS),
          ),
        },
      });
      void this.analytics?.capture(row.userId, 'migration_imported', {
        source: row.source,
        templates: report.created.templates,
        sessions: report.created.sessions,
        metrics: report.created.metrics,
        failed: report.failed.length,
      });
    } catch (error) {
      await this.fail(row, error);
    }
  }

  private async runUndo(migrationImportId: number): Promise<void> {
    const removed = await this.importer.undo(migrationImportId);
    await this.prisma.migrationImport.update({
      where: { migrationImportId },
      data: { status: MigrationStatus.UNDONE },
    });
    this.logger.log(`Import ${migrationImportId} undone: ${removed} item(s)`);
  }

  /** Deletes kept uploads whose time is up. Idempotent */
  async deleteExpiredFiles(now = new Date()): Promise<number> {
    const rows = await this.prisma.migrationImport.findMany({
      where: { filesExpireAt: { lt: now } },
      select: { migrationImportId: true, files: true, status: true },
    });
    for (const row of rows) {
      await this.files.remove(keptFiles(row.files));
      await this.prisma.migrationImport.update({
        where: { migrationImportId: row.migrationImportId },
        data: {
          files: [],
          filesExpireAt: null,
          // An import never confirmed cannot run without its files
          ...(row.status === MigrationStatus.READY ||
          row.status === MigrationStatus.NEEDS_REVIEW
            ? { status: MigrationStatus.FAILED, error: 'files_expired' }
            : {}),
        },
      });
    }
    return rows.length;
  }

  // --------------------------------------------------------------------

  private async load(row: MigrationImport) {
    const kept = keptFiles(row.files);
    if (kept.length === 0) {
      throw new BadRequestException('files_expired');
    }
    const uploads = [];
    for (const file of kept) {
      uploads.push({ path: file.name, bytes: await this.files.read(file) });
    }
    const { language, ...user } = await this.prisma.user.findUniqueOrThrow({
      where: { userId: row.userId },
      select: { ...USER_SELECT, language: true },
    });
    const bundle = readMigration(row.source, uploads, language);
    const target: ImportTarget = {
      migrationImportId: row.migrationImportId,
      source: row.source,
      user,
      athleteId: row.athleteId,
    };
    return { bundle, target };
  }

  private async fail(row: MigrationImport, error: unknown) {
    const reason =
      error instanceof ArchiveTooLargeError
        ? 'archive_too_large'
        : error instanceof Error
          ? error.message.slice(0, 500)
          : 'unknown';
    this.logger.warn(`Import ${row.migrationImportId} failed: ${reason}`);
    await this.prisma.migrationImport.update({
      where: { migrationImportId: row.migrationImportId },
      data: {
        status:
          error instanceof ArchiveTooLargeError
            ? MigrationStatus.FAILED
            : MigrationStatus.NEEDS_REVIEW,
        error: reason,
        filesExpireAt: new Date(Date.now() + KEEP_FOR_REVIEW_MS),
      },
    });
    // An export that breaks the importer is ours to fix, not the user's
    if (!(error instanceof ArchiveTooLargeError)) {
      this.analytics?.captureException(error, {
        migrationImportId: row.migrationImportId,
        source: row.source,
      });
    }
  }

  /**
   * Tells the maintainer, through the error tracker: it runs without the
   * user's consent and names no one, only the import
   */
  private alert(row: MigrationImport, unreadableCount: number) {
    this.analytics?.captureException(
      new MigrationNeedsReviewError(
        row.migrationImportId,
        row.source,
        unreadableCount,
      ),
      { migrationImportId: row.migrationImportId, source: row.source },
    );
  }

  private targetAthlete(user: AuthUser, athleteId?: number): number {
    if (!athleteId || athleteId === user.athlete?.athleteId) {
      if (!user.athlete) throw new BadRequestException('No athlete profile');
      return user.athlete.athleteId;
    }
    const coaches = user.coachAthletes?.some(
      (link) => link.athleteId === athleteId,
    );
    if (!coaches) {
      throw new ForbiddenException('You do not coach this athlete');
    }
    return athleteId;
  }

  private async own(user: AuthUser, migrationImportId: number) {
    const row = await this.prisma.migrationImport.findUnique({
      where: { migrationImportId },
    });
    if (!row || row.userId !== user.userId) {
      throw new NotFoundException('Import not found');
    }
    return row;
  }

  private async enqueue(
    kind: MigrationJobData['kind'],
    migrationImportId: number,
  ) {
    await this.queue.add(
      kind,
      { kind, migrationImportId },
      {
        // One job per import and step: a double click queues nothing twice.
        // A maintainer runs an analysis again through the CLI, not the queue
        jobId: `migration-${kind}-${migrationImportId}`,
        attempts: 2,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: { age: 7 * 24 * 3600 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    );
  }
}

function keptFiles(files: Prisma.JsonValue): KeptFile[] {
  return keptFilesOf(files);
}

function toDto(row: MigrationImport): MigrationImportDto {
  return {
    migrationImportId: row.migrationImportId,
    source: row.source as unknown as MIGRATION_SOURCE,
    status: row.status as unknown as MIGRATION_STATUS,
    athleteId: row.athleteId,
    fileNames: keptFiles(row.files).map((file) => file.name),
    bytes: row.bytes,
    preview: (row.preview as unknown as MigrationPreviewDto | null) ?? null,
    report: (row.report as unknown as MigrationReportDto | null) ?? null,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  };
}
