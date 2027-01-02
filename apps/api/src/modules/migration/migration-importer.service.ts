import { HttpException, Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  EventType,
  MetricType,
  MigrationItemKind,
  MigrationSource,
  Prisma,
  UserLanguage,
} from '@openathlete/database';
import {
  EVENT_TYPE,
  type MigrationPreviewDto,
  type MigrationReportDto,
  countPlanWeeks,
  createWorkoutSchema,
  mapWorkoutDtoToPrisma,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { SPORT_LABELS } from 'src/common/constants/sport-labels.constant';
import { validTimeZone, zonedInstant } from 'src/common/utils/time-zone';
import { FtpChangedEvent, PlannedLoadInputsChangedEvent } from 'src/events';
import type { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { EventService } from 'src/modules/core/services/event.service';
import { ManualFitImportService } from 'src/modules/core/services/manual-fit-import.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import type { UploadedFile } from './archive';
import type {
  BundleSession,
  BundleTemplate,
  BundleWarning,
  MigrationBundle,
} from './bundle';
import { plannedSeconds } from './bundle';
import { recordedFile } from './formats/activity-files';
import { libraryPlanId, libraryPlanOf, mainSportOf } from './library-plan';

/** Sessions without a time land at noon, as the MCP tools place them */
const DEFAULT_TIME = '12:00';
const MAX_EXAMPLES = 3;
const MAX_UNREADABLE_LISTED = 50;

export interface ImportTarget {
  migrationImportId: number;
  source: MigrationSource;
  /** The uploader, acting with their own rights */
  user: AuthUser;
  /** Whose calendar and metrics receive sessions and metrics */
  athleteId: number | null;
  /** Names activities the source left unnamed */
  language?: UserLanguage;
  /** Names the library plan a dated plan sent without an athlete becomes */
  planName?: string;
}

/**
 * Writes a bundle. The only code that does: adapters read, this creates.
 *
 * Each row it creates is recorded as a MigrationItem under the source's id,
 * scoped to the athlete (sessions, metrics) or the uploader (library). An
 * item already recorded is skipped, so an export imported twice, or an
 * import run again after a failure, creates nothing twice.
 */
@Injectable()
export class MigrationImporterService {
  private readonly logger = new Logger(MigrationImporterService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventService,
    private readonly recordings: ManualFitImportService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  /** What importing would do, without writing anything */
  async preview(
    target: ImportTarget,
    bundle: MigrationBundle,
    /** The upload, opened: recordings the calendar already holds count as existing */
    files: Iterable<UploadedFile> = [],
  ): Promise<MigrationPreviewDto> {
    const known = await this.knownIds(target);
    const existingMetrics = await this.existingMetricKeys(target, bundle);
    const count = (kind: MigrationItemKind, ids: string[]) => {
      const fresh = new Set(ids.filter((id) => !known.has(key(kind, id))));
      return { new: fresh.size, existing: ids.length - fresh.size };
    };
    return {
      folders: count(
        MigrationItemKind.TEMPLATE_FOLDER,
        bundle.folders.map((f) => f.externalId),
      ),
      templates: count(
        MigrationItemKind.TEMPLATE,
        bundle.templates.map((t) => t.externalId),
      ),
      sessions: target.athleteId
        ? count(
            MigrationItemKind.EVENT,
            bundle.sessions.map((s) => s.externalId),
          )
        : // Without an athlete, one plan of the library holds them all
          bundle.sessions.length === 0
          ? { new: 0, existing: 0 }
          : known.has(
                key(
                  MigrationItemKind.TRAINING_PLAN,
                  libraryPlanId(bundle.sessions),
                ),
              )
            ? { new: 0, existing: bundle.sessions.length }
            : { new: bundle.sessions.length, existing: 0 },
      metrics: target.athleteId
        ? {
            new: bundle.metrics.filter(
              (m) => !existingMetrics.has(metricKey(m.type, m.date)),
            ).length,
            existing: bundle.metrics.filter((m) =>
              existingMetrics.has(metricKey(m.type, m.date)),
            ).length,
          }
        : { new: 0, existing: 0 },
      activities: target.athleteId
        ? await this.countActivities(target.athleteId, bundle, files, known)
        : { new: 0, existing: 0 },
      firstDate: firstDate(bundle.sessions),
      lastDate: lastDate(bundle.sessions),
      warnings: groupWarnings(bundle.warnings),
      unreadable: bundle.unreadable.slice(0, MAX_UNREADABLE_LISTED),
      unreadableCount: bundle.unreadable.length,
    };
  }

  /**
   * An archive mostly holds what the athlete's watch or Strava already
   * synced: counting it as new promised hundreds of activities the import
   * then skipped
   */
  private async countActivities(
    athleteId: number,
    bundle: MigrationBundle,
    files: Iterable<UploadedFile>,
    known: Set<string>,
  ) {
    const wanted = new Map(
      bundle.activities
        .filter(
          (a) => !known.has(key(MigrationItemKind.ACTIVITY, a.externalId)),
        )
        .map((a) => [a.path, a]),
    );
    let fresh = 0;
    for (const file of files) {
      const activity = wanted.get(file.path);
      if (!activity) continue;
      wanted.delete(file.path);
      let recorded = false;
      try {
        recorded = await this.recordings.alreadyRecorded(
          athleteId,
          recordedFile(file.bytes, activity.format),
        );
      } catch {
        // Unreadable: the import says why
      }
      if (!recorded) fresh++;
    }
    // Not found among the files: counted new, as before
    fresh += wanted.size;
    return { new: fresh, existing: bundle.activities.length - fresh };
  }

  /**
   * `files` gives the upload again, opened, for the recorded activities:
   * the bundle says where they are, not what they hold
   */
  async import(
    target: ImportTarget,
    bundle: MigrationBundle,
    files: Iterable<UploadedFile> = [],
  ): Promise<MigrationReportDto> {
    const zero = () => ({
      folders: 0,
      templates: 0,
      sessions: 0,
      metrics: 0,
      activities: 0,
    });
    const report: MigrationReportDto = {
      created: zero(),
      skipped: zero(),
      failed: [],
      warnings: groupWarnings(bundle.warnings),
      unreadableCount: bundle.unreadable.length,
    };
    const known = await this.knownIds(target);

    const folderIds = await this.importFolders(target, bundle, known, report);
    for (const template of bundle.templates) {
      await this.once(
        target,
        known,
        MigrationItemKind.TEMPLATE,
        template.externalId,
        report,
        'templates',
        (tx) => this.createTemplate(tx, target, template, folderIds),
      );
    }

    if (target.athleteId === null && bundle.sessions.length > 0) {
      await this.importLibraryPlan(target, bundle, known, report);
    }

    if (target.athleteId !== null) {
      const timeZone = await this.athleteTimeZone(target.athleteId);
      for (const session of bundle.sessions) {
        await this.once(
          target,
          known,
          MigrationItemKind.EVENT,
          session.externalId,
          report,
          'sessions',
          () => this.createSession(target, session, timeZone),
        );
      }
      await this.importMetrics(target, bundle, report);
      // The sessions above were estimated before these thresholds existed,
      // and the rows are written without MetricService: estimate them again
      if (report.created.metrics > 0) {
        this.eventEmitter?.emit(
          PlannedLoadInputsChangedEvent.SLUG,
          new PlannedLoadInputsChangedEvent({ athleteId: target.athleteId }),
        );
      }
      if (
        report.created.metrics > 0 &&
        bundle.metrics.some((metric) => metric.type === MetricType.FTP_CYCLING)
      ) {
        this.eventEmitter?.emit(
          FtpChangedEvent.SLUG,
          new FtpChangedEvent({ athleteId: target.athleteId }),
        );
      }
      await this.importActivities(target, bundle, files, known, report);
    }
    return report;
  }

  /**
   * Removes what an import created, and nothing else. Rows the user deleted
   * since are already gone with their items.
   */
  async undo(migrationImportId: number): Promise<number> {
    const items = await this.prisma.migrationItem.findMany({
      where: { migrationImportId },
      select: {
        kind: true,
        eventId: true,
        athleteMetricId: true,
        eventTemplateFolderId: true,
        trainingPlanTemplateId: true,
      },
    });
    // An activity has rows of its own (streams, records, weather): it goes
    // the way any deleted activity goes, one at a time
    for (const item of items) {
      if (item.kind === MigrationItemKind.ACTIVITY && item.eventId) {
        await this.events.removeEvent(item.eventId, { notify: false });
      }
    }
    const eventIds = items
      .filter((item) => item.kind !== MigrationItemKind.ACTIVITY)
      .map((item) => item.eventId)
      .filter((id): id is number => id !== null);
    const metricIds = items
      .map((item) => item.athleteMetricId)
      .filter((id): id is number => id !== null);
    const folderIds = items
      .map((item) => item.eventTemplateFolderId)
      .filter((id): id is number => id !== null);
    const planIds = items
      .map((item) => item.trainingPlanTemplateId)
      .filter((id): id is number => id !== null);
    const ftp = await this.prisma.athleteMetric.findFirst({
      where: {
        athleteMetricId: { in: metricIds },
        type: MetricType.FTP_CYCLING,
      },
      select: { athleteId: true },
    });

    await this.prisma.$transaction(
      async (tx) => {
        await tx.eventTemplate.deleteMany({
          where: { eventId: { in: eventIds } },
        });
        await deleteEvents(tx, eventIds);
        await tx.athleteMetric.deleteMany({
          where: { athleteMetricId: { in: metricIds } },
        });
        // Calendars it was applied to keep their sessions, as when the
        // coach deletes a plan
        await tx.trainingPlanTemplate.deleteMany({
          where: { trainingPlanTemplateId: { in: planIds } },
        });
        // Only the folders left empty: the user may have filed their own
        // templates in one
        await tx.eventTemplateFolder.deleteMany({
          where: {
            eventTemplateFolderId: { in: folderIds },
            eventTemplates: { none: {} },
            childFolders: { none: {} },
          },
        });
        await tx.migrationItem.deleteMany({ where: { migrationImportId } });
      },
      { timeout: 120_000 },
    );
    if (ftp) {
      this.eventEmitter?.emit(
        FtpChangedEvent.SLUG,
        new FtpChangedEvent({ athleteId: ftp.athleteId }),
      );
    }
    return items.length;
  }

  /** Runs `create` unless the item exists, and records what it created */
  private async once(
    target: ImportTarget,
    known: Set<string>,
    kind: MigrationItemKind,
    externalId: string,
    report: MigrationReportDto,
    counter: keyof MigrationReportDto['created'],
    create: (tx: Prisma.TransactionClient) => Promise<CreatedRow>,
  ): Promise<CreatedRow | null> {
    if (known.has(key(kind, externalId))) {
      report.skipped[counter]++;
      return null;
    }
    try {
      // The row and its item together: a row without its item would be
      // created again by the next run. Sessions go through EventService,
      // outside this transaction, which is why a failed item removes them
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await create(tx);
        try {
          await tx.migrationItem.create({
            data: {
              kind,
              scope: scopeOf(target, kind),
              source: target.source,
              externalId,
              migrationImportId: target.migrationImportId,
              ...created,
            },
          });
        } catch (error) {
          if (kind === MigrationItemKind.EVENT && created.eventId) {
            await deleteEvents(this.prisma, [created.eventId]);
          }
          throw error;
        }
        return created;
      });
      known.add(key(kind, externalId));
      report.created[counter]++;
      return row;
    } catch (error) {
      // One bad item does not stop the rest: it is listed in the report
      this.logger.warn(
        `Import ${target.migrationImportId}: ${kind} ${externalId} failed: ${String(error)}`,
      );
      report.failed.push({ kind, externalId, reason: errorReason(error) });
      return null;
    }
  }

  private async importFolders(
    target: ImportTarget,
    bundle: MigrationBundle,
    known: Set<string>,
    report: MigrationReportDto,
  ): Promise<Map<string, number>> {
    const ids = await this.knownFolderIds(target);
    // Parents first: a folder's parent is created before it
    const pending = [...bundle.folders];
    while (pending.length > 0) {
      const index = pending.findIndex(
        (folder) =>
          !folder.parentExternalId || ids.has(folder.parentExternalId),
      );
      if (index < 0) break; // a parent that is not in the bundle
      const [folder] = pending.splice(index, 1);
      const created = await this.once(
        target,
        known,
        MigrationItemKind.TEMPLATE_FOLDER,
        folder.externalId,
        report,
        'folders',
        async (tx) => {
          const row = await tx.eventTemplateFolder.create({
            data: {
              name: folder.name,
              userId: target.user.userId,
              parentFolderId: folder.parentExternalId
                ? (ids.get(folder.parentExternalId) ?? null)
                : null,
            },
          });
          return { eventTemplateFolderId: row.eventTemplateFolderId };
        },
      );
      if (created?.eventTemplateFolderId) {
        ids.set(folder.externalId, created.eventTemplateFolderId);
      }
    }
    return ids;
  }

  /**
   * A dated plan sent to the library (a coach's plan, without the athlete
   * it is for) becomes one plan of the library, which the coach applies to
   * their athletes. Counted as its sessions.
   */
  private async importLibraryPlan(
    target: ImportTarget,
    bundle: MigrationBundle,
    known: Set<string>,
    report: MigrationReportDto,
  ) {
    const count = bundle.sessions.length;
    const skipped = report.skipped.sessions;
    const created = await this.once(
      target,
      known,
      MigrationItemKind.TRAINING_PLAN,
      libraryPlanId(bundle.sessions),
      report,
      'sessions',
      async (tx) => {
        const name = (target.planName || 'Import').slice(0, 120);
        const content = libraryPlanOf(bundle.sessions, name);
        const plan = await tx.trainingPlanTemplate.create({
          data: {
            userId: target.user.userId,
            name,
            sport: mainSportOf(bundle.sessions),
            weeks: countPlanWeeks(content.cycles),
            content: content as Prisma.InputJsonValue,
          },
        });
        return { trainingPlanTemplateId: plan.trainingPlanTemplateId };
      },
    );
    if (created) report.created.sessions += count - 1;
    else if (report.skipped.sessions > skipped)
      report.skipped.sessions += count - 1;
  }

  /** A template is a training event of no athlete, filed in the library */
  private async createTemplate(
    tx: Prisma.TransactionClient,
    target: ImportTarget,
    template: BundleTemplate,
    folderIds: Map<string, number>,
  ): Promise<CreatedRow> {
    const steps = createWorkoutSchema.parse({ steps: template.steps }).steps;
    const now = new Date();
    const event = await tx.event.create({
      data: {
        name: template.name,
        type: EventType.TRAINING,
        startDate: now,
        endDate: now,
        createdById: target.user.userId,
        training: {
          create: {
            sport: template.sport,
            description: template.description ?? '',
            goalDuration: plannedSeconds(template),
            goalDistance: template.plannedDistance ?? null,
            ...(steps.length
              ? { workout: { create: mapWorkoutDtoToPrisma({ steps }) } }
              : {}),
          },
        },
      },
    });
    await tx.eventTemplate.create({
      data: {
        userId: target.user.userId,
        eventId: event.eventId,
        folderId: template.folderExternalId
          ? (folderIds.get(template.folderExternalId) ?? null)
          : null,
      },
    });
    return { eventId: event.eventId };
  }

  /**
   * Through EventService, as a session planned by hand: rights, zones and
   * the sync to the athlete's watch apply the same way
   */
  private async createSession(
    target: ImportTarget,
    session: BundleSession,
    timeZone: string,
  ): Promise<CreatedRow> {
    const start = zonedInstant(
      session.date,
      session.time ?? DEFAULT_TIME,
      timeZone,
    );
    const goalDuration = plannedSeconds(session);
    const end = new Date(start.getTime() + (goalDuration ?? 0) * 1000);
    const created = await this.events.createEvent(target.user, {
      type: EVENT_TYPE.TRAINING,
      athleteId: target.athleteId,
      startDate: start,
      endDate: end,
      name: session.name.slice(0, 100) || '—',
      sport: session.sport,
      description: session.description ?? '',
      goalDuration,
      goalDistance: session.plannedDistance ?? null,
      workout: session.steps.length ? { steps: session.steps } : null,
    });
    return { eventId: created.eventId };
  }

  /**
   * A day that already has a value keeps it: what the athlete or their
   * watch recorded wins over an older platform's copy
   */
  private async importMetrics(
    target: ImportTarget,
    bundle: MigrationBundle,
    report: MigrationReportDto,
  ) {
    const athleteId = target.athleteId!;
    const existing = await this.existingMetricKeys(target, bundle);
    const seen = new Set<string>();
    for (const metric of bundle.metrics) {
      const id = metricKey(metric.type, metric.date);
      if (existing.has(id) || seen.has(id)) {
        report.skipped.metrics++;
        continue;
      }
      seen.add(id);
      try {
        const row = await this.prisma.athleteMetric.create({
          data: {
            athleteId,
            type: metric.type,
            date: new Date(`${metric.date}T00:00:00Z`),
            value: metric.value,
          },
        });
        await this.prisma.migrationItem.create({
          data: {
            kind: MigrationItemKind.METRIC,
            scope: `athlete:${athleteId}`,
            source: target.source,
            externalId: id,
            migrationImportId: target.migrationImportId,
            athleteMetricId: row.athleteMetricId,
          },
        });
        report.created.metrics++;
      } catch (error) {
        report.failed.push({
          kind: MigrationItemKind.METRIC,
          externalId: id,
          reason: errorReason(error),
        });
      }
    }
  }

  /**
   * Each file once: the same file again, or an activity the athlete's watch
   * already synced, is skipped. One bad file does not stop the others
   */
  private async importActivities(
    target: ImportTarget,
    bundle: MigrationBundle,
    files: Iterable<UploadedFile>,
    known: Set<string>,
    report: MigrationReportDto,
  ) {
    if (bundle.activities.length === 0) return;
    const athleteId = target.athleteId!;
    const wanted = new Map(bundle.activities.map((a) => [a.path, a]));
    const labels = SPORT_LABELS[languageOf(target.language)];
    const created = report.created as Required<MigrationReportDto['created']>;
    const skipped = report.skipped as Required<MigrationReportDto['skipped']>;
    for (const file of files) {
      const activity = wanted.get(file.path);
      if (!activity) continue;
      wanted.delete(file.path);
      if (known.has(key(MigrationItemKind.ACTIVITY, activity.externalId))) {
        skipped.activities++;
        continue;
      }
      try {
        const result = await this.recordings.importRecorded(athleteId, {
          ...recordedFile(file.bytes, activity.format),
          name:
            activity.name ||
            ((sport) => labels[sport as keyof typeof labels] ?? labels.OTHER),
          description: activity.description,
          sport: activity.sport,
        });
        skipped.activities += result.duplicates;
        // A multisport file gives one activity per sport, each its own item
        for (const [index, eventId] of result.eventIds.entries()) {
          await this.recordActivity(
            target,
            index === 0
              ? activity.externalId
              : `${activity.externalId}:${index}`,
            eventId,
          );
          created.activities++;
        }
        known.add(key(MigrationItemKind.ACTIVITY, activity.externalId));
      } catch (error) {
        // Devices also export weighings and settings as FIT files: not ours
        if (
          error instanceof HttpException &&
          error.message === 'FIT_NOT_ACTIVITY'
        ) {
          skipped.activities++;
          continue;
        }
        report.failed.push({
          kind: MigrationItemKind.ACTIVITY,
          externalId: activity.path,
          reason:
            error instanceof HttpException
              ? String(error.message)
              : errorReason(error),
        });
      }
    }
  }

  /** The item, or the activity goes: one without the other would stay */
  private async recordActivity(
    target: ImportTarget,
    externalId: string,
    eventId: number,
  ) {
    try {
      await this.prisma.migrationItem.create({
        data: {
          kind: MigrationItemKind.ACTIVITY,
          scope: scopeOf(target, MigrationItemKind.ACTIVITY),
          source: target.source,
          externalId,
          migrationImportId: target.migrationImportId,
          eventId,
        },
      });
    } catch (error) {
      await this.events.removeEvent(eventId, { notify: false });
      throw error;
    }
  }

  private async knownIds(target: ImportTarget): Promise<Set<string>> {
    const items = await this.prisma.migrationItem.findMany({
      where: {
        source: target.source,
        scope: {
          in: [
            `user:${target.user.userId}`,
            ...(target.athleteId ? [`athlete:${target.athleteId}`] : []),
          ],
        },
      },
      select: { kind: true, externalId: true },
    });
    return new Set(items.map((item) => key(item.kind, item.externalId)));
  }

  private async knownFolderIds(
    target: ImportTarget,
  ): Promise<Map<string, number>> {
    const items = await this.prisma.migrationItem.findMany({
      where: {
        source: target.source,
        scope: `user:${target.user.userId}`,
        kind: MigrationItemKind.TEMPLATE_FOLDER,
        eventTemplateFolderId: { not: null },
      },
      select: { externalId: true, eventTemplateFolderId: true },
    });
    return new Map(
      items.map((item) => [item.externalId, item.eventTemplateFolderId!]),
    );
  }

  private async existingMetricKeys(
    target: ImportTarget,
    bundle: MigrationBundle,
  ): Promise<Set<string>> {
    if (!target.athleteId || bundle.metrics.length === 0) return new Set();
    const rows = await this.prisma.athleteMetric.findMany({
      where: {
        athleteId: target.athleteId,
        type: { in: [...new Set(bundle.metrics.map((m) => m.type))] },
        date: {
          gte: new Date(`${minDate(bundle.metrics)}T00:00:00Z`),
          lte: new Date(`${maxDate(bundle.metrics)}T00:00:00Z`),
        },
      },
      select: { type: true, date: true },
    });
    return new Set(
      rows.map((row) =>
        metricKey(row.type, row.date.toISOString().slice(0, 10)),
      ),
    );
  }

  private async athleteTimeZone(athleteId: number): Promise<string> {
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId },
      select: { user: { select: { timeZone: true } } },
    });
    return validTimeZone(athlete?.user.timeZone);
  }
}

type CreatedRow = Partial<
  Pick<
    Prisma.MigrationItemUncheckedCreateInput,
    | 'eventId'
    | 'athleteMetricId'
    | 'eventTemplateFolderId'
    | 'trainingPlanTemplateId'
  >
>;

/** Planned sessions and templates hang off their event's training */
async function deleteEvents(
  tx: Prisma.TransactionClient | PrismaService,
  eventIds: number[],
) {
  if (eventIds.length === 0) return;
  await tx.eventTraining.deleteMany({ where: { eventId: { in: eventIds } } });
  await tx.event.deleteMany({ where: { eventId: { in: eventIds } } });
}

function key(kind: MigrationItemKind, externalId: string): string {
  return `${kind}:${externalId}`;
}

function scopeOf(target: ImportTarget, kind: MigrationItemKind): string {
  return kind === MigrationItemKind.EVENT ||
    kind === MigrationItemKind.METRIC ||
    kind === MigrationItemKind.ACTIVITY
    ? `athlete:${target.athleteId}`
    : `user:${target.user.userId}`;
}

function languageOf(language: UserLanguage | undefined): Language {
  return (language ?? UserLanguage.EN) as unknown as Language;
}

function metricKey(type: string, date: string): string {
  return `${type}:${date}`;
}

function groupWarnings(warnings: BundleWarning[]) {
  const groups = new Map<
    string,
    { code: string; count: number; examples: string[] }
  >();
  for (const warning of warnings) {
    const group = groups.get(warning.code) ?? {
      code: warning.code,
      count: 0,
      examples: [],
    };
    group.count++;
    const example = [warning.where, warning.detail].filter(Boolean).join(': ');
    if (example && group.examples.length < MAX_EXAMPLES) {
      group.examples.push(example);
    }
    groups.set(warning.code, group);
  }
  return [...groups.values()];
}

function firstDate(sessions: BundleSession[]): string | null {
  return sessions.length ? minDate(sessions) : null;
}

function lastDate(sessions: BundleSession[]): string | null {
  return sessions.length ? maxDate(sessions) : null;
}

function minDate(rows: { date: string }[]): string {
  return rows.reduce(
    (min, row) => (row.date < min ? row.date : min),
    rows[0].date,
  );
}

function maxDate(rows: { date: string }[]): string {
  return rows.reduce(
    (max, row) => (row.date > max ? row.date : max),
    rows[0].date,
  );
}

function errorReason(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 200);
  return 'unknown';
}
