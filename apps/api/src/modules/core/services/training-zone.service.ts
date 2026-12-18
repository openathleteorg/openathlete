import { subject } from '@casl/ability';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { Prisma, SportType, TrainingZoneType } from '@openathlete/database';
import {
  CreateTrainingZoneDto,
  UpdateTrainingZoneDto,
  zonePaletteColor,
  zoneReferenceOf,
} from '@openathlete/shared';

import { startOfZonedDay, validTimeZone } from 'src/common/utils/time-zone';
import { PlannedLoadInputsChangedEvent } from 'src/events';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { toZonedDateKey } from '../helpers/training-load';
import {
  planTargetMoves,
  planZoneSet,
  zoneSetError,
} from '../helpers/zone-sets';

export type ZoneSetInput = {
  name?: string;
  description?: string;
  min: number;
  max: number;
  color?: string;
};

/** A planned session one of whose steps targets a zone that would go */
export type SessionLosingZone = {
  eventId: number;
  name: string;
  startDate: Date;
  zoneNames: string[];
};

/**
 * The set would delete zones that planned sessions target: the caller
 * decides with `force`, after telling the user.
 */
export class ZoneTargetsRemovedException extends ConflictException {
  constructor(readonly sessions: SessionLosingZone[]) {
    super({
      message:
        'Planned sessions target zones this change removes. Pass force to remove them anyway.',
      sessions,
    });
  }
}

const sessionOf = {
  eventTraining: {
    select: {
      sport: true,
      event: { select: { eventId: true, name: true, startDate: true } },
    },
  },
} as const;

@Injectable()
export class TrainingZoneService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  async getAllForAthlete(user: AuthUser, athleteId: number) {
    const ability = await this.abilities.getFor({ user });
    // Check access to athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }
    const zones = await this.prisma.trainingZone.findMany({
      where: { athleteId: athleteId },
      include: { values: true },
      orderBy: { index: 'asc' },
    });
    return zones;
  }

  /**
   * Time in zones depends on the zones: the background job reads it again.
   * So does the load of planned sessions set in zones: the recalculation job
   * estimates it again.
   */
  private async afterZonesChange(athleteId: number) {
    await this.prisma.eventActivity.updateMany({
      where: { event: { athleteId } },
      data: { intensityVersion: 0 },
    });
    this.eventEmitter?.emit(
      PlannedLoadInputsChangedEvent.SLUG,
      new PlannedLoadInputsChangedEvent({ athleteId }),
    );
  }

  async create(user: AuthUser, dto: CreateTrainingZoneDto) {
    const ability = await this.abilities.getFor({ user });
    // Check access to athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: dto.athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to update this athlete');
    }
    const existingCount = await this.prisma.trainingZone.count({
      where: { athleteId: dto.athleteId, type: dto.type },
    });
    const zone = await this.prisma.trainingZone.create({
      data: {
        name: dto.name,
        description: dto.description ?? '',
        index: existingCount,
        type: dto.type,
        color: dto.color,
        athleteId: dto.athleteId,
        values: {
          create: [{ min: dto.min, max: dto.max, sports: dto.sports }],
        },
      },
      include: { values: true },
    });
    await this.afterZonesChange(dto.athleteId);
    return zone;
  }

  async update(
    user: AuthUser,
    trainingZoneId: number,
    dto: UpdateTrainingZoneDto,
  ) {
    const ability = await this.abilities.getFor({ user });
    const zone = await this.prisma.trainingZone.findUnique({
      where: { trainingZoneId: trainingZoneId },
      include: { values: true },
    });
    if (!zone) throw new NotFoundException('Training zone not found');
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: zone.athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to update this athlete');
    }
    const sameSports = (sports: string[]) =>
      [...sports].sort().join() === [...dto.sports].sort().join();
    // Several ranges are one per set of sports: only that one changes
    const value =
      zone.values.length > 1
        ? zone.values.find((candidate) => sameSports(candidate.sports))
        : zone.values[0];
    if (zone.values.length > 1 && !value) {
      throw new BadRequestException(
        'This zone has a range per set of sports: give the sports of the range to change.',
      );
    }
    const range = { min: dto.min, max: dto.max, sports: dto.sports };
    const updatedZone = await this.prisma.trainingZone.update({
      where: { trainingZoneId: trainingZoneId },
      data: {
        name: dto.name,
        description: dto.description ?? '',
        color: dto.color,
        ...(dto.type && { type: dto.type }),
        values: value
          ? {
              update: [
                {
                  where: { trainingZoneValueId: value.trainingZoneValueId },
                  data: range,
                },
              ],
            }
          : { create: [range] },
      },
      include: { values: true },
    });
    await this.afterZonesChange(zone.athleteId);
    return updatedZone;
  }

  /**
   * Makes `zones` the athlete's set of zones of a type for these sports, in
   * one go: the set's rows are reused in order, extra zones created, surplus
   * ones deleted. Other sets give up these sports, and one left without any
   * is deleted. Planned sessions whose sport moves to this set follow their
   * zone by rank; one that would lose its zone makes the call fail with
   * ZoneTargetsRemovedException unless `force`. Returns the set and the sets
   * that gave up sports.
   */
  async replaceSet(
    user: AuthUser,
    athleteId: number,
    type: TrainingZoneType,
    sports: SportType[],
    zones: ZoneSetInput[],
    options: { force?: boolean } = {},
  ) {
    const ability = await this.abilities.getFor({ user });
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId },
      include: { user: { select: { timeZone: true } } },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to update this athlete');
    }
    // A session later today is still to do, whatever hour it was planned at
    const timeZone = validTimeZone(athlete.user?.timeZone);
    const today = startOfZonedDay(
      toZonedDateKey(new Date(), timeZone),
      timeZone,
    );
    const targetSports = [...new Set(sports)];
    if (!targetSports.length) {
      throw new BadRequestException('A set of zones needs at least one sport.');
    }
    const invalid = zoneSetError(type, zones);
    if (invalid) throw new BadRequestException(invalid);

    const result = await this.prisma.$transaction(async (tx) => {
      // Parallel sport edits can both trim the same all-sports range.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7140, ${athleteId}::int)`;
      const existing = await tx.trainingZone.findMany({
        where: { athleteId, type },
        include: { values: true },
      });
      const plan = planZoneSet(existing, targetSports, zones.length);
      const byId = new Map(existing.map((zone) => [zone.trainingZoneId, zone]));
      const fields = (position: number) => {
        const zone = zones[position];
        return {
          name: zone.name || `Zone ${position + 1}`,
          description: zone.description ?? '',
          color: zone.color ?? zonePaletteColor(position, zones.length),
        };
      };

      // Planned sessions keep their zone targets: exports send a step whose
      // zone is gone without any target
      const targets = await this.plannedZoneTargets(tx, athleteId, today, [
        ...plan.surplus,
        ...plan.removed.flatMap((set) => set.zoneIds),
        ...plan.trimmed.flatMap((set) => set.zoneIds),
      ]);
      const moves = planTargetMoves(
        existing,
        plan,
        targetSports,
        zones.length,
        targets,
      );
      const lostBySession = new Map<number, SessionLosingZone>();
      for (const target of targets) {
        if (!moves.lost.includes(target.targetId)) continue;
        const session = lostBySession.get(target.session.eventId) ?? {
          ...target.session,
          zoneNames: [],
        };
        const name = byId.get(target.zoneId)!.name;
        if (!session.zoneNames.includes(name)) session.zoneNames.push(name);
        lostBySession.set(session.eventId, session);
      }
      const lostSessions = [...lostBySession.values()];
      if (lostSessions.length && !options.force) {
        throw new ZoneTargetsRemovedException(lostSessions);
      }

      const deleted = [
        ...plan.surplus,
        ...plan.removed.flatMap((set) => set.zoneIds),
      ];
      if (deleted.length) {
        await tx.trainingZoneValue.deleteMany({
          where: { trainingZoneId: { in: deleted } },
        });
        await tx.trainingZone.deleteMany({
          where: { trainingZoneId: { in: deleted } },
        });
      }
      for (const trimmed of plan.trimmed) {
        for (const id of trimmed.zoneIds) {
          for (const value of byId.get(id)!.values) {
            const sports = value.sports.length
              ? value.sports.filter((sport) => trimmed.sports.includes(sport))
              : trimmed.sports;
            const where = { trainingZoneValueId: value.trainingZoneValueId };
            if (!sports.length) {
              await tx.trainingZoneValue.delete({ where });
            } else if (sports.length !== value.sports.length) {
              await tx.trainingZoneValue.update({ where, data: { sports } });
            }
          }
        }
      }

      const setIds: number[] = [...plan.reused];
      for (const [position, zoneId] of plan.reused.entries()) {
        const [first, ...others] = byId.get(zoneId)!.values;
        if (others.length) {
          await tx.trainingZoneValue.deleteMany({
            where: {
              trainingZoneValueId: {
                in: others.map((value) => value.trainingZoneValueId),
              },
            },
          });
        }
        const range = {
          min: zones[position].min,
          max: zones[position].max,
          sports: targetSports,
        };
        await tx.trainingZone.update({
          where: { trainingZoneId: zoneId },
          data: {
            ...fields(position),
            values: first
              ? {
                  update: [
                    {
                      where: { trainingZoneValueId: first.trainingZoneValueId },
                      data: range,
                    },
                  ],
                }
              : { create: [range] },
          },
        });
      }
      for (let created = 0; created < plan.created; created++) {
        const position = plan.reused.length + created;
        const zone = await tx.trainingZone.create({
          data: {
            ...fields(position),
            index: plan.order.findIndex(
              (slot) => 'created' in slot && slot.created === created,
            ),
            type,
            athleteId,
            values: {
              create: [
                {
                  min: zones[position].min,
                  max: zones[position].max,
                  sports: targetSports,
                },
              ],
            },
          },
        });
        setIds.push(zone.trainingZoneId);
      }

      for (const [position, zoneId] of setIds.entries()) {
        const moved = moves.moved
          .filter((move) => move.position === position)
          .map((move) => move.targetId);
        if (!moved.length) continue;
        await tx.workoutStepTarget.updateMany({
          where: { workoutStepTargetId: { in: moved } },
          data: {
            targetValue: zoneId,
            zoneReference:
              zoneReferenceOf({
                trainingZoneId: zoneId,
                index: position,
                name: fields(position).name,
                type,
              }) ?? Prisma.DbNull,
          },
        });
      }

      // Indexes order the zones of a type, and a set's zones by their rank
      for (const [index, slot] of plan.order.entries()) {
        if (!('zoneId' in slot) || byId.get(slot.zoneId)?.index === index) {
          continue;
        }
        await tx.trainingZone.update({
          where: { trainingZoneId: slot.zoneId },
          data: { index },
        });
      }

      const set = await tx.trainingZone.findMany({
        where: { trainingZoneId: { in: setIds } },
        include: { values: true },
        orderBy: { index: 'asc' },
      });
      return {
        set,
        trimmed: plan.trimmed,
        removed: plan.removed,
        surplus: plan.surplus,
        retargeted: new Set(
          targets
            .filter((target) =>
              moves.moved.some((move) => move.targetId === target.targetId),
            )
            .map((target) => target.session.eventId),
        ).size,
        sessionsLosingZones: lostSessions,
      };
    });
    await this.afterZonesChange(athleteId);
    return result;
  }

  /**
   * ZONE targets among these zones in sessions still to do: not done, not
   * linked to an activity, from `today` on. Repeat blocks are one level deep.
   */
  private async plannedZoneTargets(
    tx: Prisma.TransactionClient,
    athleteId: number,
    today: Date,
    zoneIds: number[],
  ) {
    if (!zoneIds.length) return [];
    const planned = {
      relatedActivityId: null,
      doneAt: null,
      event: { athleteId, startDate: { gte: today } },
    };
    const rows = await tx.workoutStepTarget.findMany({
      where: {
        targetType: 'ZONE',
        targetValue: { in: zoneIds },
        step: {
          OR: [
            { workout: { eventTraining: planned } },
            {
              repeatParent: {
                step: { workout: { eventTraining: planned } },
              },
            },
          ],
        },
      },
      select: {
        workoutStepTargetId: true,
        targetValue: true,
        step: {
          select: {
            workout: { select: sessionOf },
            repeatParent: {
              select: {
                step: { select: { workout: { select: sessionOf } } },
              },
            },
          },
        },
      },
    });
    return rows.map((row) => {
      const { sport, event } = (row.step.workout ??
        row.step.repeatParent!.step.workout!)!.eventTraining;
      return {
        targetId: row.workoutStepTargetId,
        zoneId: row.targetValue!,
        sport,
        session: event,
      };
    });
  }

  async delete(user: AuthUser, trainingZoneId: number) {
    const ability = await this.abilities.getFor({ user });
    const zone = await this.prisma.trainingZone.findUnique({
      where: { trainingZoneId: trainingZoneId },
    });
    if (!zone) throw new NotFoundException('Training zone not found');
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: zone.athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to update this athlete');
    }
    await this.prisma.trainingZoneValue.deleteMany({
      where: { trainingZoneId: trainingZoneId },
    });
    await this.prisma.trainingZone.delete({
      where: { trainingZoneId: trainingZoneId },
    });
    await this.afterZonesChange(zone.athleteId);
    return { success: true };
  }
}
