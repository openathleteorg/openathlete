import { Injectable, Logger } from '@nestjs/common';

import { compressActivityStream } from 'src/modules/core/helpers/activity-stream';
import { readStream } from 'src/modules/core/helpers/stored-stream';
import { EVENT_INCLUDES } from 'src/modules/core/services/event-includes';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/** Where the export is written: an HTTP response, or a buffer in tests. */
export interface ExportSink {
  write(chunk: string): unknown;
  end(): unknown;
}

export const ACCOUNT_EXPORT_FORMAT = 'openathlete-export-v1';

/** Events are read and written in batches so large accounts stream. */
const EVENT_BATCH = 100;
/** Up to 5,000 points each */
const ROUTE_BATCH = 50;

/**
 * Everything a user can take with them (GDPR right to data portability), as
 * one JSON document. Secrets are never part of it: password hash, provider
 * and push tokens, AI keys. Columns of sensitive tables are listed one by
 * one so that a new secret column cannot leak by default.
 *
 * Activity streams (GPS, heart rate...) are large: they are only included
 * when asked for.
 */
@Injectable()
export class AccountExportService {
  private readonly logger = new Logger(AccountExportService.name);

  constructor(private readonly prisma: PrismaService) {}

  async export(
    userId: number,
    sink: ExportSink,
    options: { includeStreams: boolean },
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { userId },
      select: {
        email: true,
        firstName: true,
        lastName: true,
        gender: true,
        language: true,
        timeZone: true,
        trainingReminders: true,
        emailTips: true,
        emailRecap: true,
        emailQuestionnaires: true,
        emailWeekly: true,
        emailCoachWeekly: true,
        emailNewsConsentAt: true,
        unitSystem: true,
        roles: true,
        onboardingCompleted: true,
        acquisitionSource: true,
        signupAttribution: true,
        referralCode: true,
        // Who invited the user, by first name like their coaches: never
        // another person's email or id
        referredBy: { select: { firstName: true } },
        createdAt: true,
        subscription: {
          select: {
            plan: true,
            status: true,
            cancelAtPeriodEnd: true,
            createdAt: true,
          },
        },
        // One-time Supporter payments; their invoices are in the app
        supporterPayments: {
          select: {
            amountCents: true,
            currency: true,
            months: true,
            termsOfSaleVersion: true,
            termsAcceptedAt: true,
            refundedAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        },
        // The onboarding, recap and news emails sent, and when
        lifecycleEmails: { select: { kind: true, ref: true, sentAt: true } },
        // "I'm looking for a coach", as last sent
        coachSearchRequest: {
          select: {
            sport: true,
            goal: true,
            language: true,
            format: true,
            city: true,
            budget: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        athlete: { select: { athleteId: true } },
      },
    });
    const athleteId = user.athlete?.athleteId;

    const write = (key: string, value: unknown, last = false) =>
      sink.write(
        `${JSON.stringify(key)}:${JSON.stringify(value)}${last ? '' : ','}`,
      );

    sink.write('{');
    write('format', ACCOUNT_EXPORT_FORMAT);
    write('exportedAt', new Date().toISOString());
    write('user', { ...user, athlete: undefined });
    write('athlete', athleteId ? await this.athleteData(athleteId) : null);
    write('coaching', await this.coaching(userId));
    write('clubs', await this.clubs(userId, athleteId));
    write('templates', await this.templates(userId));
    write('trainingPlanLibrary', await this.trainingPlanLibrary(userId));
    write('messages', await this.messages(userId));
    // World: the Sparks, the items owned, the routes ridden in full, the
    // segment times, the days ridden and the week's goals reached
    write('world', {
      wallet: await this.prisma.worldWallet.findUnique({
        where: { userId },
        select: {
          sparks: true,
          lifetime: true,
          nickname: true,
          createdAt: true,
        },
      }),
      items: await this.prisma.worldPurchase.findMany({
        where: { userId },
        select: { itemId: true, price: true, createdAt: true },
        orderBy: { worldPurchaseId: 'asc' },
      }),
      badges: await this.prisma.worldBadge.findMany({
        where: { userId },
        select: { routeId: true, earnedAt: true },
        orderBy: { worldBadgeId: 'asc' },
      }),
      efforts: await this.prisma.worldEffort.findMany({
        where: { userId },
        select: {
          segmentId: true,
          timeMs: true,
          avgPowerW: true,
          createdAt: true,
        },
        orderBy: { worldEffortId: 'asc' },
      }),
      days: await this.prisma.worldRideDay.findMany({
        where: { userId },
        select: { day: true, ridingS: true, distanceM: true, ascentM: true },
        orderBy: { day: 'asc' },
      }),
      goals: await this.prisma.worldGoal.findMany({
        where: { userId },
        select: { goalId: true, sparks: true, reachedAt: true },
        orderBy: { worldGoalId: 'asc' },
      }),
    });
    // Messages the user wrote to send later
    write(
      'scheduledMessages',
      await this.prisma.scheduledMessage.findMany({
        where: { senderId: userId },
        select: {
          content: true,
          mode: true,
          title: true,
          sendAt: true,
          status: true,
          sentAt: true,
          createdAt: true,
        },
        orderBy: { scheduledMessageId: 'asc' },
      }),
    );
    write(
      'activityAlertSettings',
      await this.prisma.coachActivityAlertSettings.findMany({
        where: { coachUserId: userId },
        select: {
          athleteId: true,
          notifyComments: true,
          notifyRpe: true,
          notifyNewActivities: true,
        },
      }),
    );
    // Bounds the user watches, as a coach, on athletes' metrics
    write(
      'metricThresholds',
      await this.prisma.coachMetricThreshold.findMany({
        where: { coachUserId: userId },
        select: { athleteId: true, metricType: true, min: true, max: true },
        orderBy: { metricThresholdId: 'asc' },
      }),
    );
    // Automatic alerts the user received as a coach
    write(
      'monitoringEpisodes',
      await this.prisma.coachMonitoringEpisode.findMany({
        where: { coachUserId: userId },
        select: {
          athleteId: true,
          metricKey: true,
          level: true,
          startedOn: true,
          resolvedAt: true,
          notifiedAt: true,
          acknowledgedAt: true,
          current: true,
          low: true,
          high: true,
        },
        orderBy: { episodeId: 'asc' },
      }),
    );
    // Measures the user defined as a coach, without athletes' values
    write(
      'customMetrics',
      await this.prisma.customMetric.findMany({
        where: { coachUserId: userId },
        select: {
          name: true,
          unit: true,
          direction: true,
          decimals: true,
          athleteCanLog: true,
          template: true,
          archivedAt: true,
          createdAt: true,
        },
        orderBy: { customMetricId: 'asc' },
      }),
    );
    // The user's private notes as a coach, whoever they are about
    write(
      'coachNotes',
      await this.prisma.coachNote.findMany({
        where: { coachUserId: userId },
        select: {
          title: true,
          content: true,
          pinned: true,
          athleteId: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { coachNoteId: 'asc' },
      }),
    );
    // The questionnaires the user wrote as a coach
    write(
      'questionnaires',
      await this.prisma.questionnaire.findMany({
        where: { coachUserId: userId },
        select: {
          title: true,
          description: true,
          scoreKind: true,
          scoreMetricType: true,
          archivedAt: true,
          createdAt: true,
          questions: {
            select: {
              position: true,
              type: true,
              label: true,
              help: true,
              required: true,
              config: true,
              inScore: true,
              metricType: true,
              archivedAt: true,
            },
            orderBy: { position: 'asc' },
          },
        },
        orderBy: { questionnaireId: 'asc' },
      }),
    );
    write(
      'coachNotebook',
      await this.prisma.coachNotebook.findUnique({
        where: { coachUserId: userId },
        select: { content: true, updatedAt: true },
      }),
    );
    // The strength exercises the user added to the library
    write(
      'customExercises',
      await this.prisma.customExercise.findMany({
        where: { userId },
        select: {
          customExerciseId: true,
          name: true,
          instructions: true,
          mediaUrl: true,
          bodyPart: true,
          equipment: true,
          defaultDurationType: true,
          defaultDurationValue: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { customExerciseId: 'asc' },
      }),
    );
    // The blocks of steps the user kept for the session editor
    write(
      'workoutBlocks',
      await this.prisma.workoutBlock.findMany({
        where: { userId },
        select: {
          name: true,
          sport: true,
          steps: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { workoutBlockId: 'asc' },
      }),
    );
    // The routes the user kept to plan for their athletes
    sink.write('"coachRoutes":[');
    await this.writeCoachRoutes(userId, sink);
    sink.write('],');

    // What the images in notes and messages are; their ids are those the
    // texts reference
    write(
      'images',
      await this.prisma.storedFile.findMany({
        where: { ownerUserId: userId },
        select: {
          storedFileId: true,
          contentType: true,
          size: true,
          purpose: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    );
    write('aiAssistant', await this.aiAssistant(userId));
    write('aiSettings', await this.aiSettings(userId));

    sink.write('"events":[');
    if (athleteId) {
      await this.writeEvents(athleteId, sink, options.includeStreams);
    }
    sink.write(']}');
    sink.end();
    this.logger.log(`Data export for user ${userId}`);
  }

  private async athleteData(athleteId: number) {
    return this.prisma.athlete.findUniqueOrThrow({
      where: { athleteId },
      select: {
        createdAt: true,
        settings: true,
        metrics: { orderBy: { date: 'asc' } },
        sleepNights: { orderBy: [{ date: 'asc' }, { source: 'asc' }] },
        // Measures the athlete's coaches defined, with the athlete's values
        customMetricValues: {
          select: {
            date: true,
            value: true,
            customMetric: { select: { name: true, unit: true } },
          },
          orderBy: { date: 'asc' },
        },
        trainingZones: { include: { values: true } },
        equipment: true,
        injuries: true,
        // The athlete's alone: a coach's export never holds what was shared
        // with them
        menstrualSettings: {
          select: {
            enabledAt: true,
            hormonalContraception: true,
            aiEnabledAt: true,
            alertsPausedSince: true,
          },
        },
        menstrualPeriods: {
          select: {
            startDate: true,
            endDate: true,
            source: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { startDate: 'asc' },
        },
        menstrualDayLogs: {
          select: {
            date: true,
            flow: true,
            symptoms: {
              select: { symptom: true, severity: true },
              orderBy: { symptom: 'asc' },
            },
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { date: 'asc' },
        },
        menstrualShares: {
          select: {
            grantedAt: true,
            coach: { select: { firstName: true, lastName: true } },
          },
          orderBy: { grantedAt: 'asc' },
        },
        // The coaches whose AI assistants may use the data
        mcpCoachAccesses: {
          select: {
            grantedAt: true,
            coach: { select: { firstName: true, lastName: true } },
          },
          orderBy: { grantedAt: 'asc' },
        },
        availability: true,
        trainingPlans: true,
        cycles: { include: { weeks: true } },
        trainingLoadCalculations: { include: { entries: true } },
        records: true,
        garminPersonalConnection: {
          select: {
            activities: true,
            metrics: true,
            automatic: true,
            excludedSports: true,
            status: true,
            lastSyncedAt: true,
            createdAt: true,
            incidents: {
              select: {
                externalId: true,
                name: true,
                windowStart: true,
                windowEnd: true,
                stage: true,
                reason: true,
                quarantineVersion: true,
                occurrences: true,
                firstSeenAt: true,
                lastSeenAt: true,
                resolvedAt: true,
              },
              orderBy: { firstSeenAt: 'asc' },
            },
          },
        },
        // Connection details only, never the OAuth tokens
        providerAccounts: {
          select: {
            provider: true,
            status: true,
            externalUserId: true,
            scopes: true,
            importActivitiesEnabled: true,
            excludedSports: true,
            // Activities the sport filter left out, as receipts
            skippedImports: {
              select: { externalId: true, sport: true, createdAt: true },
            },
            exportWorkoutsEnabled: true,
            importMetricsEnabled: true,
            activityDescriptionEnabled: true,
            activityDescriptionLanguage: true,
            createdAt: true,
          },
        },
      },
    });
  }

  /** Who coaches the user and whom they coach, by name. */
  /** The clubs the user belongs to, and the groups they made or are in */
  private async clubs(userId: number, athleteId: number | undefined) {
    const groupName = { select: { name: true } };
    return {
      memberships: await this.prisma.clubMember.findMany({
        where: { userId },
        select: {
          role: true,
          createdAt: true,
          club: { select: { name: true } },
        },
        orderBy: { clubMemberId: 'asc' },
      }),
      ownGroups: await this.prisma.athleteGroup.findMany({
        where: { ownerUserId: userId },
        select: {
          athleteGroupId: true,
          name: true,
          parentId: true,
          members: { select: { athleteId: true } },
        },
        orderBy: { athleteGroupId: 'asc' },
      }),
      entrustedGroups: await this.prisma.athleteGroupStaff.findMany({
        where: { userId },
        select: { group: groupName },
      }),
      // Whether the user said they come to club sessions
      sessionAnswers: await this.prisma.clubSessionAttendance.findMany({
        where: { userId },
        select: {
          date: true,
          going: true,
          session: { select: { title: true } },
        },
      }),
      groupsIn: athleteId
        ? await this.prisma.athleteGroupMember.findMany({
            where: { athleteId },
            select: { group: groupName },
          })
        : [],
    };
  }

  private async coaching(userId: number) {
    const [coaches, athletes] = await Promise.all([
      this.prisma.coachAthlete.findMany({
        where: { athlete: { userId } },
        select: {
          createdAt: true,
          user: { select: { firstName: true, lastName: true } },
        },
      }),
      this.prisma.coachAthlete.findMany({
        where: { userId },
        select: {
          createdAt: true,
          athlete: {
            select: { user: { select: { firstName: true, lastName: true } } },
          },
        },
      }),
    ]);
    return {
      coaches: coaches.map(({ user, createdAt }) => ({
        ...user,
        since: createdAt,
      })),
      athletes: athletes.map(({ athlete, createdAt }) => ({
        ...athlete.user,
        since: createdAt,
      })),
    };
  }

  private async templates(userId: number) {
    return this.prisma.eventTemplate.findMany({
      where: { userId },
      select: {
        createdAt: true,
        folder: { select: { name: true } },
        event: { include: EVENT_INCLUDES },
      },
    });
  }

  /** Library plans, in the format they import back from */
  private async trainingPlanLibrary(userId: number) {
    return this.prisma.trainingPlanTemplate.findMany({
      where: { userId },
      select: {
        name: true,
        description: true,
        goal: true,
        sport: true,
        level: true,
        weeks: true,
        content: true,
        createdAt: true,
        folder: { select: { name: true } },
      },
      orderBy: { trainingPlanTemplateId: 'asc' },
    });
  }

  /** Messages the user wrote; other people's messages are theirs. */
  private async messages(userId: number) {
    return this.prisma.message.findMany({
      where: { senderId: userId, activityNotice: null },
      select: { messageThreadId: true, content: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  private async aiAssistant(userId: number) {
    return this.prisma.agentThread.findMany({
      where: { userId },
      include: { messages: { include: { blocks: true } } },
    });
  }

  /** Providers, models and instructions the user set up, never the keys. */
  private async aiSettings(userId: number) {
    const [credentials, models, instructions, usage, insights] =
      await Promise.all([
        this.prisma.aiCredential.findMany({
          where: { userId },
          select: {
            provider: true,
            label: true,
            apiKeyHint: true,
            baseUrl: true,
            createdAt: true,
          },
        }),
        this.prisma.aiModelPreference.findMany({
          where: { userId },
          select: {
            task: true,
            modelId: true,
            credential: { select: { label: true } },
          },
        }),
        this.prisma.aiCustomInstruction.findMany({
          where: { userId },
          select: { task: true, instructions: true, updatedAt: true },
          orderBy: { task: 'asc' },
        }),
        this.prisma.aiUsage.findMany({
          where: { userId },
          select: {
            day: true,
            task: true,
            source: true,
            inputTokens: true,
            outputTokens: true,
            calls: true,
          },
          orderBy: [{ day: 'asc' }, { task: 'asc' }],
        }),
        // What the AI wrote for the user: reviews, explanations, drafts
        this.prisma.aiInsight.findMany({
          where: { userId, status: 'READY' },
          select: {
            kind: true,
            subjectKey: true,
            result: true,
            requestedAt: true,
          },
          orderBy: { requestedAt: 'asc' },
        }),
      ]);
    return {
      keys: credentials,
      models,
      instructions,
      usage: monthlyAiUsage(usage),
      insights,
    };
  }

  /** The routes a user kept, as items of a JSON array already open */
  private async writeCoachRoutes(userId: number, sink: ExportSink) {
    let after = 0;
    for (;;) {
      const routes = await this.prisma.coachRoute.findMany({
        where: { userId, coachRouteId: { gt: after } },
        select: {
          coachRouteId: true,
          name: true,
          sport: true,
          distance: true,
          elevationGain: true,
          points: true,
          source: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { coachRouteId: 'asc' },
        take: ROUTE_BATCH,
      });
      for (const { coachRouteId, ...route } of routes) {
        sink.write(`${after ? ',' : ''}${JSON.stringify(route)}`);
        after = coachRouteId;
      }
      if (routes.length < ROUTE_BATCH) return;
    }
  }

  /** The events of an athlete, as items of a JSON array already open */
  async writeEvents(
    athleteId: number,
    sink: ExportSink,
    includeStreams: boolean,
  ) {
    let cursor: number | undefined;
    let first = true;
    for (;;) {
      const events = await this.prisma.event.findMany({
        where: { athleteId },
        orderBy: { eventId: 'asc' },
        take: EVENT_BATCH,
        ...(cursor ? { skip: 1, cursor: { eventId: cursor } } : {}),
        include: {
          ...EVENT_INCLUDES,
          training: {
            include: {
              ...EVENT_INCLUDES.training.include,
              // The route planned for the session: the athlete or their coach
              // put it there
              route: {
                select: {
                  name: true,
                  distance: true,
                  elevationGain: true,
                  points: true,
                  source: true,
                  recordedAt: true,
                },
              },
            },
          },
          // The athlete's answers, with the questions they answer
          questionnaire: {
            select: {
              questionnaireId: true,
              answeredAt: true,
              score: true,
              answers: {
                select: {
                  valueNumber: true,
                  valueText: true,
                  valueOptions: true,
                  question: {
                    select: { label: true, type: true, config: true },
                  },
                },
                orderBy: { question: { position: 'asc' } },
              },
            },
          },
          activity: {
            include: {
              storedStream: true,
              feedbackQuestions: true,
              segments: true,
              weather: true,
              // What the original file is. The file itself is not in this
              // JSON: ActivityFileExportService gives its owner all of theirs
              file: {
                select: {
                  format: true,
                  size: true,
                  sha256: true,
                  source: true,
                  createdAt: true,
                },
              },
              // Pivot assignments — the source of truth for what an activity
              // carries (#336 minor); the legacy equipmentId alone would miss
              // the chains/cassettes attached via the pivot
              equipmentAssignments: { include: { equipment: true } },
            },
          },
        },
      });
      for (const event of events) {
        const { activity } = event;
        const stream =
          activity && includeStreams ? await readStream(activity) : null;
        const exported = activity
          ? {
              ...event,
              activity: {
                ...activity,
                stream: stream ? compressActivityStream(stream) : undefined,
                storedStream: undefined,
              },
            }
          : event;
        sink.write(`${first ? '' : ','}${JSON.stringify(exported)}`);
        first = false;
      }
      if (events.length < EVENT_BATCH) return;
      cursor = events[events.length - 1].eventId;
    }
  }
}

/**
 * AI usage is counted per day; the export keeps its monthly totals, the
 * shape it always had.
 */
export function monthlyAiUsage(
  rows: {
    day: Date;
    task: string;
    source: string;
    inputTokens: number;
    outputTokens: number;
    calls: number;
  }[],
) {
  const months = new Map<
    string,
    {
      month: Date;
      task: string;
      source: string;
      inputTokens: number;
      outputTokens: number;
      calls: number;
    }
  >();
  for (const { day, ...row } of rows) {
    const month = new Date(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1),
    );
    const key = `${month.toISOString()}|${row.task}|${row.source}`;
    const total = months.get(key);
    if (total) {
      total.inputTokens += row.inputTokens;
      total.outputTokens += row.outputTokens;
      total.calls += row.calls;
    } else {
      months.set(key, { month, ...row });
    }
  }
  return [...months.values()];
}
