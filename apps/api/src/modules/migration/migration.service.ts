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
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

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
  MIGRATION_API_SOURCES,
  MIGRATION_FAILURES,
  MIGRATION_SOURCE,
  MIGRATION_STATUS,
  type MigrationFailure,
  type MigrationImportDto,
  type MigrationPreviewDto,
  type MigrationReportDto,
} from '@openathlete/shared';
import { ApiEnvSchemaType } from '@openathlete/shared';

import { peppersOf } from 'src/common/security/peppers';
import { formatZoned, validTimeZone } from 'src/common/utils/time-zone';
import { SendEmailEvent } from 'src/events/send-email.event';
import { AiCredentialCipher } from 'src/modules/ai/services/ai-credential-cipher';
import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import type { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { readMigration } from './adapters';
import { readIntervalsIcu } from './adapters/intervals-icu.adapter';
import {
  IntervalsIcuAuthError,
  fetchIntervalsIcu,
} from './adapters/intervals-icu.client';
import {
  ArchiveTooLargeError,
  type UploadedFile,
  baseName,
  expandFiles,
} from './archive';
import { detectSource } from './detect';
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
  | {
      kind: 'analyze';
      migrationImportId: number;
      /** A maintainer's rerun of a confirmed import: import what is new */
      thenImport?: boolean;
      /**
       * Run by a maintainer (`openathlete migration-analyze`): an import
       * the user handed to the team is released to them
       */
      byMaintainer?: boolean;
    }
  | { kind: 'import'; migrationImportId: number }
  | { kind: 'undo'; migrationImportId: number };

const DAY_MS = 24 * 3600 * 1000;

interface ApiCredentials {
  apiKey: string;
  athleteId: string | null;
}

class FilesExpiredError extends Error {
  constructor() {
    super('files_expired');
  }
}

/** Failures the user can fix (another file, another key): no review */
const USER_FIXABLE: [new (...args: never[]) => Error, MigrationFailure][] = [
  [ArchiveTooLargeError, 'archive_too_large'],
  [IntervalsIcuAuthError, 'api_key_refused'],
  [FilesExpiredError, 'files_expired'],
];
/**
 * How long uploads are kept: briefly once imported, longer when part of
 * them could not be read, for a maintainer to adapt the importer
 */
const KEEP_AFTER_DONE_MS = 7 * DAY_MS;
const KEEP_FOR_REVIEW_MS = 60 * DAY_MS;
const KEEP_UNCONFIRMED_MS = 30 * DAY_MS;
/** Read, never confirmed: the user hears about it once, after this long */
const REMIND_UNCONFIRMED_MS = 2 * DAY_MS;

const ACCOUNT_ARCHIVES: MigrationSource[] = [
  MigrationSource.GARMIN,
  MigrationSource.STRAVA,
];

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

/**
 * Raised to the error tracker when items of an import failed one by one:
 * the import ends, the report lists them, and the most common reasons
 * tell the maintainer where to look
 */
export class MigrationItemsFailedError extends Error {
  constructor(
    readonly migrationImportId: number,
    readonly source: MigrationSource,
    failed: { kind: string; reason: string }[],
  ) {
    const counts = new Map<string, number>();
    for (const item of failed) {
      const key = `${item.kind} ${item.reason}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const top = [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([key, count]) => `${key} x${count}`)
      .join(', ');
    super(
      `Migration import ${migrationImportId} (${source}): ${failed.length} item(s) failed: ${top}`,
    );
    this.name = 'MigrationItemsFailedError';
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
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly emitter: EventEmitter2,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {
    this.cipher = new AiCredentialCipher(
      peppersOf(config),
      'openathlete/migration-credentials',
    );
  }

  private readonly cipher: AiCredentialCipher;

  async create(
    user: AuthUser,
    body: CreateMigrationImportDto,
    uploads: UploadedTempFile[],
  ): Promise<MigrationImportDto> {
    const readsApi = MIGRATION_API_SOURCES.includes(body.source);
    if (readsApi && !body.apiKey) {
      throw new BadRequestException('An API key is needed');
    }
    if (!readsApi && uploads.length === 0) {
      throw new BadRequestException('No file');
    }
    if (uploads.length > MAX_MIGRATION_UPLOAD_FILES) {
      throw new BadRequestException('Too many files');
    }
    const bytes = uploads.reduce((sum, file) => sum + file.size, 0);
    if (bytes > MAX_MIGRATION_UPLOAD_BYTES) {
      throw new BadRequestException('Upload too large');
    }
    if (body.assisted && !this.teamEmail()) {
      throw new ServiceUnavailableException('Migration help is off');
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
        assisted: body.assisted,
        note: body.note || null,
        filesExpireAt: new Date(Date.now() + KEEP_UNCONFIRMED_MS),
        credentials: body.apiKey
          ? this.cipher.encrypt(
              JSON.stringify({
                apiKey: body.apiKey,
                athleteId: body.externalAthleteId ?? null,
              } satisfies ApiCredentials),
            )
          : null,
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
        return this.analyze(
          data.migrationImportId,
          data.thenImport,
          data.byMaintainer,
        );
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
  async analyze(
    migrationImportId: number,
    thenImport = false,
    byMaintainer = false,
  ): Promise<void> {
    const row = await this.prisma.migrationImport.update({
      where: { migrationImportId },
      data: { status: MigrationStatus.ANALYZING, error: null },
    });
    try {
      const { bundle, target, uploads } = await this.load(row);
      const preview = await this.importer.preview(
        target,
        bundle,
        expandFiles(uploads),
      );
      const readable =
        preview.templates.new +
        preview.templates.existing +
        preview.sessions.new +
        preview.sessions.existing +
        preview.metrics.new +
        preview.metrics.existing +
        (preview.activities?.new ?? 0) +
        (preview.activities?.existing ?? 0);
      // Files we could not read, or nothing at all to import: the team looks
      const unreadable = preview.unreadableCount > 0 || readable === 0;
      // The user asked the team to do it: the team looks before they do
      const heldForTeam = row.assisted && !byMaintainer;
      // Nothing to import is never "ready": an empty export, or an account
      // archive sent to a library, goes to the team instead
      const ready = readable > 0 && !heldForTeam;
      const status =
        ready && thenImport
          ? MigrationStatus.IMPORTING
          : ready
            ? MigrationStatus.READY
            : MigrationStatus.NEEDS_REVIEW;
      const toReview = (unreadable || heldForTeam) && !row.reviewSince;
      const released = byMaintainer && !!row.reviewSince && ready;
      await this.prisma.migrationImport.update({
        where: { migrationImportId },
        data: {
          status,
          preview: preview as unknown as Prisma.InputJsonValue,
          filesExpireAt: new Date(
            Date.now() +
              (unreadable ? KEEP_FOR_REVIEW_MS : KEEP_UNCONFIRMED_MS),
          ),
          ...(toReview ? { reviewSince: new Date() } : {}),
          ...(released ? { reviewSince: null } : {}),
        },
      });
      if (preview.unreadableCount > 0) {
        this.alert(row, preview.unreadableCount);
      }
      if (toReview) {
        await this.notifyReview(row, {
          reason: heldForTeam ? 'assisted' : 'unreadable',
          unreadableCount: preview.unreadableCount,
          // A partial preview already tells the user on the page
          userStage:
            status !== MigrationStatus.NEEDS_REVIEW
              ? null
              : heldForTeam
                ? 'assisted'
                : 'received',
        });
      }
      if (released) await this.notifyUser(row, 'ready');
      if (ready && thenImport) await this.runImport(migrationImportId);
    } catch (error) {
      await this.fail(row, error);
    }
  }

  private async runImport(migrationImportId: number): Promise<void> {
    const row = await this.prisma.migrationImport.findUniqueOrThrow({
      where: { migrationImportId },
    });
    try {
      const { bundle, target, uploads } = await this.load(row);
      // Opened again, one file at a time, for the recorded activities
      const report = await this.importer.import(
        target,
        bundle,
        expandFiles(uploads),
      );
      const needsReview = report.unreadableCount > 0;
      await this.prisma.migrationImport.update({
        where: { migrationImportId },
        data: {
          status: MigrationStatus.DONE,
          // The key served its purpose: nothing reads it again
          credentials: null,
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
        activities: report.created.activities ?? 0,
        failed: report.failed.length,
      });
      if (report.failed.length > 0) {
        this.analytics?.captureException(
          new MigrationItemsFailedError(
            migrationImportId,
            row.source,
            report.failed,
          ),
          { migrationImportId, source: row.source },
        );
      }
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

  /**
   * Imports read but never confirmed: most were left at the preview, as if
   * importing were done. One reminder each, whichever container runs first
   */
  async remindUnconfirmed(now = new Date()): Promise<number> {
    const rows = await this.prisma.migrationImport.findMany({
      where: {
        status: MigrationStatus.READY,
        remindedAt: null,
        updatedAt: { lt: new Date(now.getTime() - REMIND_UNCONFIRMED_MS) },
        filesExpireAt: { gt: now },
      },
      // The latest first: several imports of one user make one email
      orderBy: { migrationImportId: 'desc' },
    });
    // Whoever imported something since has moved on: usually the same
    // archive, sent twice
    const done = await this.prisma.migrationImport.findMany({
      where: {
        userId: { in: rows.map((row) => row.userId) },
        status: MigrationStatus.DONE,
      },
      select: { userId: true, migrationImportId: true },
    });
    const movedOn = (row: (typeof rows)[number]) =>
      done.some(
        (later) =>
          later.userId === row.userId &&
          later.migrationImportId > row.migrationImportId,
      );
    const reminded = new Set<number>();
    for (const row of rows) {
      const claimed = await this.prisma.migrationImport.updateMany({
        where: { migrationImportId: row.migrationImportId, remindedAt: null },
        data: { remindedAt: now },
      });
      if (claimed.count === 0 || reminded.has(row.userId) || movedOn(row))
        continue;
      await this.notifyUser(row, 'waiting', this.teamEmail());
      reminded.add(row.userId);
    }
    return reminded.size;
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
          credentials: null,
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
    const { language, timeZone, ...user } =
      await this.prisma.user.findUniqueOrThrow({
        where: { userId: row.userId },
        select: { ...USER_SELECT, language: true, timeZone: true },
      });
    const uploads: UploadedFile[] = row.credentials
      ? []
      : await this.readFiles(row);
    // The archive says what it is, whatever tile was picked
    const detected = row.credentials ? null : detectSource(uploads);
    const source = detected ?? row.source;
    // An account archive holds activities and metrics, nothing a library
    // keeps: it goes to its uploader's calendar, when they have one
    const athleteId =
      row.athleteId ??
      (ACCOUNT_ARCHIVES.includes(source)
        ? (user.athlete?.athleteId ?? null)
        : null);
    if (source !== row.source || athleteId !== row.athleteId) {
      await this.prisma.migrationImport.update({
        where: { migrationImportId: row.migrationImportId },
        data: { source, athleteId },
      });
      row.source = source;
      row.athleteId = athleteId;
    }
    const bundle = row.credentials
      ? await this.readApi(row, validTimeZone(timeZone))
      : readMigration(source, uploads, language);
    const target: ImportTarget = {
      migrationImportId: row.migrationImportId,
      source,
      user,
      athleteId: row.athleteId,
      language,
      planName: baseName(keptFiles(row.files)[0]?.name ?? ''),
    };
    return { bundle, target, uploads };
  }

  private async readFiles(row: MigrationImport) {
    const kept = keptFiles(row.files);
    if (kept.length === 0) {
      throw new FilesExpiredError();
    }
    const uploads = [];
    for (const file of kept) {
      uploads.push({ path: file.name, bytes: await this.files.read(file) });
    }
    return uploads;
  }

  private async readApi(row: MigrationImport, timeZone: string) {
    const { apiKey, athleteId } = JSON.parse(
      this.cipher.decrypt(row.credentials!),
    ) as ApiCredentials;
    const today = formatZoned(new Date(), timeZone).slice(0, 10);
    switch (row.source) {
      case MigrationSource.INTERVALS_ICU:
        return readIntervalsIcu(
          await fetchIntervalsIcu(apiKey, athleteId, today),
        );
      default:
        throw new Error(`No API reader for ${row.source}`);
    }
  }

  private async fail(row: MigrationImport, error: unknown) {
    const userFixable = USER_FIXABLE.find(([type]) => error instanceof type);
    const reason = userFixable
      ? userFixable[1]
      : error instanceof Error
        ? error.message.slice(0, 500)
        : 'unknown';
    this.logger.warn(`Import ${row.migrationImportId} failed: ${reason}`);
    await this.prisma.migrationImport.update({
      where: { migrationImportId: row.migrationImportId },
      data: {
        status: userFixable
          ? MigrationStatus.FAILED
          : MigrationStatus.NEEDS_REVIEW,
        error: reason,
        filesExpireAt: new Date(Date.now() + KEEP_FOR_REVIEW_MS),
        // A refused key will not work later either
        ...(userFixable ? { credentials: null } : {}),
        ...(!userFixable && !row.reviewSince
          ? { reviewSince: new Date() }
          : {}),
      },
    });
    if (!userFixable && !row.reviewSince) {
      await this.notifyReview(row, {
        reason: row.assisted ? 'assisted' : 'error',
        unreadableCount: 0,
        error: reason,
        userStage: row.assisted ? 'assisted' : 'received',
      });
    }
    // An export that breaks the importer is ours to fix, not the user's
    if (!userFixable) {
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

  /** Where the instance's team reads migration requests; unset: no team */
  private teamEmail(): string | undefined {
    return this.config.get('MIGRATION_HELP_NOTIFY_EMAIL') || undefined;
  }

  /**
   * The import went to the team: the team is told, with the user as
   * Reply-To, and the user learns when to expect news. Nothing without a
   * team (a self-hosted instance never sends these anywhere)
   */
  private async notifyReview(
    row: MigrationImport,
    {
      reason,
      unreadableCount,
      error = null,
      userStage,
    }: {
      reason: 'assisted' | 'unreadable' | 'error';
      unreadableCount: number;
      error?: string | null;
      userStage: 'received' | 'assisted' | null;
    },
  ) {
    const to = this.teamEmail();
    if (!to) return;
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { userId: row.userId },
      select: {
        email: true,
        firstName: true,
        athlete: { select: { athleteId: true } },
      },
    });
    const files = keptFiles(row.files);
    this.emitter.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'migration-review-team',
        to,
        replyTo: user.email,
        params: {
          reason,
          migrationImportId: row.migrationImportId,
          firstName: user.firstName,
          email: user.email,
          source: sourceName(row.source) ?? row.source,
          files: `${files.length} × ${Math.max(1, Math.round(row.bytes / 1024 / 1024))} MB`,
          target:
            row.athleteId === null
              ? 'library'
              : row.athleteId === user.athlete?.athleteId
                ? 'self'
                : 'athlete',
          unreadableCount,
          error,
          note: row.note,
        },
      }),
    );
    if (userStage) await this.notifyUser(row, userStage, to);
  }

  private async notifyUser(
    row: MigrationImport,
    stage: 'received' | 'assisted' | 'ready' | 'waiting',
    replyTo: string | undefined = this.teamEmail(),
  ) {
    // Only the reminder goes out without a team to answer
    if (!replyTo && stage !== 'waiting') return;
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { userId: row.userId },
      select: { email: true },
    });
    const appUrl = (
      this.config.get('APP_URL') || this.config.get('FRONTEND_URL')
    ).replace(/\/$/, '');
    this.emitter.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'migration-review',
        to: user.email,
        replyTo,
        params: {
          stage,
          source: sourceName(row.source),
          url: `${appUrl}/dashboard/migration?import=${row.migrationImportId}`,
        },
      }),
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
    const jobId = `migration-${kind}-${migrationImportId}`;
    // A finished job keeps its id for days: an import analysed again and
    // confirmed again would be dropped as its duplicate and wait forever
    const done = await this.queue.getJob(jobId);
    if (done && ((await done.isCompleted()) || (await done.isFailed())))
      await done.remove();
    await this.queue.add(
      kind,
      { kind, migrationImportId },
      {
        // One job per import and step: a double click queues nothing twice.
        // A maintainer reruns an analysis with `openathlete migration-analyze`
        jobId,
        attempts: 2,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: { age: 7 * 24 * 3600 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    );
  }
}

/** The platform's name in emails; null for files of any tool */
function sourceName(source: MigrationSource): string | null {
  switch (source) {
    case MigrationSource.TRAININGPEAKS:
      return 'TrainingPeaks';
    case MigrationSource.INTERVALS_ICU:
      return 'intervals.icu';
    case MigrationSource.NOLIO:
      return 'Nolio';
    case MigrationSource.GARMIN:
      return 'Garmin Connect';
    case MigrationSource.STRAVA:
      return 'Strava';
    case MigrationSource.FILES:
    case MigrationSource.OTHER:
      return null;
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
    failure:
      row.status === MigrationStatus.FAILED &&
      (MIGRATION_FAILURES as readonly string[]).includes(row.error ?? '')
        ? (row.error as MigrationFailure)
        : null,
    preview: (row.preview as unknown as MigrationPreviewDto | null) ?? null,
    report: (row.report as unknown as MigrationReportDto | null) ?? null,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
    assisted: row.assisted,
  };
}
