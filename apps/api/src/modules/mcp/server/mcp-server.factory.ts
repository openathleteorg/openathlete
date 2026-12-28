import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { CoachNoteService } from 'src/modules/core/services/coach-note.service';
import { CoachService } from 'src/modules/core/services/coach.service';
import { CustomExerciseService } from 'src/modules/core/services/custom-exercise.service';
import { CycleService } from 'src/modules/core/services/cycle.service';
import { EquipmentService } from 'src/modules/core/services/equipment.service';
import { EventBatchService } from 'src/modules/core/services/event-batch.service';
import { EventBulkService } from 'src/modules/core/services/event-bulk.service';
import { EventSeriesService } from 'src/modules/core/services/event-series.service';
import { EventService } from 'src/modules/core/services/event.service';
import { MetricService } from 'src/modules/core/services/metric.service';
import { RecordService } from 'src/modules/core/services/record.service';
import { StatisticsService } from 'src/modules/core/services/statistics.service';
import { TrainingLoadService } from 'src/modules/core/services/training-load.service';
import { TrainingPlanLibraryService } from 'src/modules/core/services/training-plan-library.service';
import { TrainingZoneService } from 'src/modules/core/services/training-zone.service';
import { EventCommentService } from 'src/modules/messages/services/event-comment.service';
import { MessageThreadService } from 'src/modules/messages/services/message-thread.service';
import { MessageService } from 'src/modules/messages/services/message.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { McpPrincipal } from '../auth/mcp-auth.service';
import { ToolContext } from './context';
import { registerPrompts, serverInstructions } from './prompts';
import { registerActivityWriteTools } from './tools/activity-write.tools';
import { registerAthleteWriteTools } from './tools/athlete-write.tools';
import { registerAthleteTools } from './tools/athlete.tools';
import { registerCalendarReadTools } from './tools/calendar-read.tools';
import { registerCalendarWriteTools } from './tools/calendar-write.tools';
import {
  registerCoachTools,
  registerCoachWriteTools,
} from './tools/coach.tools';
import { ToolDeps } from './tools/deps';
import {
  registerEquipmentTools,
  registerEquipmentWriteTools,
} from './tools/equipment.tools';
import { registerExerciseTools } from './tools/exercise.tools';
import { registerInjuryWriteTools } from './tools/injury-write.tools';
import { registerLoadTools } from './tools/load.tools';
import {
  registerPlanReadTools,
  registerPlanWriteTools,
} from './tools/plan.tools';
import { registerQuestionnaireTools } from './tools/questionnaire.tools';

/**
 * Builds the MCP server of one request. Tools are registered per request
 * for its user: an agent only sees the tools its access allows, so a
 * read-only agent is never offered a write it would be refused.
 */
@Injectable()
export class McpServerFactory {
  private readonly deps: ToolDeps;

  constructor(
    prisma: PrismaService,
    abilities: CaslAbilityFactory,
    events: EventService,
    bulk: EventBulkService,
    batch: EventBatchService,
    series: EventSeriesService,
    cycles: CycleService,
    metrics: MetricService,
    load: TrainingLoadService,
    zones: TrainingZoneService,
    records: RecordService,
    statistics: StatisticsService,
    customExercises: CustomExerciseService,
    coach: CoachService,
    coachNotes: CoachNoteService,
    comments: EventCommentService,
    threads: MessageThreadService,
    messages: MessageService,
    equipment: EquipmentService,
    config: ConfigService<ApiEnvSchemaType, true>,
    plans: TrainingPlanLibraryService,
  ) {
    this.deps = {
      prisma,
      abilities,
      events,
      bulk,
      batch,
      series,
      cycles,
      metrics,
      load,
      zones,
      records,
      statistics,
      customExercises,
      coach,
      coachNotes,
      comments,
      threads,
      messages,
      equipment,
      config,
      plans,
    };
  }

  create(principal: McpPrincipal): McpServer {
    const ctx = new ToolContext(principal, this.deps.prisma);
    const server = new McpServer(
      {
        name: 'openathlete',
        title: 'OpenAthlete',
        version: '1.0.0',
        websiteUrl: 'https://openathlete.org',
      },
      {
        instructions: serverInstructions(ctx.healthFree),
        capabilities: { tools: {}, prompts: {} },
      },
    );
    if (ctx.can('read')) {
      registerAthleteTools(server, ctx, this.deps);
      registerCalendarReadTools(server, ctx, this.deps);
      registerLoadTools(server, ctx, this.deps);
      // Questionnaires ask about pain and soreness in free words, which no
      // filter removes reliably: the health-free profile goes without them
      if (!ctx.healthFree) registerQuestionnaireTools(server, ctx, this.deps);
      registerExerciseTools(server, ctx, this.deps);
      // Gear stays out of the health-free profile while the ChatGPT plugin
      // is in OpenAI's review, for the reason given for the write tools below
      if (!ctx.healthFree) registerEquipmentTools(server, ctx, this.deps);
      registerCoachTools(server, ctx, this.deps);
      // Not in the ChatGPT profile, whose tools stay as reviewed by OpenAI
      if (!ctx.healthFree) registerPlanReadTools(server, ctx, this.deps);
    }
    if (ctx.can('write')) {
      // Changing or deleting recorded activities stays out of the health-free
      // profile: while the ChatGPT plugin is in OpenAI's review, a destructive
      // tool appearing or vanishing there would change its tool list mid-review
      if (!ctx.healthFree) registerActivityWriteTools(server, ctx, this.deps);
      registerCalendarWriteTools(server, ctx, this.deps);
      registerAthleteWriteTools(server, ctx, this.deps);
      // The injury log stays out of the health-free profile: its tools name a
      // body part and a pain score, which is health data
      if (!ctx.healthFree) registerInjuryWriteTools(server, ctx, this.deps);
      if (!ctx.healthFree) registerEquipmentWriteTools(server, ctx, this.deps);
      registerCoachWriteTools(server, ctx, this.deps);
      if (!ctx.healthFree) registerPlanWriteTools(server, ctx, this.deps);
    }
    registerPrompts(server, ctx.can('write'), ctx.healthFree);
    return server;
  }
}
