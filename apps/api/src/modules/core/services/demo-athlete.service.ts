import { randomBytes } from 'node:crypto';

import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';

import { Prisma, UserLanguage } from '@openathlete/database';
import {
  AthleteDigest,
  AthleteDigestResult,
  DemoAthleteDto,
  READINESS_HISTORY_DAYS,
} from '@openathlete/shared';

import { defaultHeartrateZones } from 'src/common/constants/training-zones.constant';
import { demoEmail } from 'src/common/utils/demo-athlete';
import {
  addDaysToDateKey,
  validTimeZone,
  zonedClock,
} from 'src/common/utils/time-zone';
import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { AccountDeletionService } from 'src/modules/auth/services/account-deletion.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { QueueService } from 'src/modules/queue/queue.service';

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

/** Weeks of history; the current and next weeks are planned on top */
export const DEMO_WEEKS = 8;
const DELETE_ATTEMPTS = 5;

const DEMO_LOCK = 7_307;

type SessionKind = 'easy' | 'intervals' | 'tempo' | 'long';

interface SessionShape {
  /** Day of the week, Monday = 0 */
  day: number;
  /** UTC hour it starts */
  hour: number;
  minutes: number;
  /** Planned effort, 0 to 1 */
  rpe: number;
  /** Speed in m/s, and heart rate as a share of the reserve */
  speed: number;
  hrReserve: number;
}

/** A runner's week: two quality sessions, an easy run, the long run */
const WEEK: Record<SessionKind, SessionShape> = {
  intervals: {
    day: 1,
    hour: 17,
    minutes: 60,
    rpe: 0.8,
    speed: 3.5,
    hrReserve: 0.78,
  },
  easy: {
    day: 2,
    hour: 17,
    minutes: 50,
    rpe: 0.4,
    speed: 3.03,
    hrReserve: 0.64,
  },
  tempo: {
    day: 3,
    hour: 17,
    minutes: 55,
    rpe: 0.7,
    speed: 3.39,
    hrReserve: 0.8,
  },
  long: {
    day: 6,
    hour: 8,
    minutes: 95,
    rpe: 0.55,
    speed: 2.94,
    hrReserve: 0.68,
  },
};

/** Volume of each week, oldest first: a build with two easier weeks */
const LOAD = [0.85, 0.9, 0.95, 0.75, 0.95, 1, 1.05, 0.8, 0.9, 0.95];

const HR_MAX = 188;
const HR_REST = 50;

type Texts = Record<SessionKind, { name: string; description: string }>;

/** Sessions in the coach's language: the demo reads like their own athletes */
const SESSIONS: Record<UserLanguage, Texts> = {
  FR: {
    easy: {
      name: 'Footing',
      description: 'Allure facile, en aisance respiratoire.',
    },
    intervals: {
      name: 'Fractionné : 6 × 800 m',
      description:
        '20 min d’échauffement, 6 × 800 m à allure 5 km, 2 min de récupération trottinée.',
    },
    tempo: {
      name: 'Tempo : 3 × 10 min',
      description: '3 × 10 min à allure seuil, 3 min de récupération.',
    },
    long: {
      name: 'Sortie longue',
      description:
        'Endurance fondamentale, les 15 dernières minutes un peu plus vite.',
    },
  },
  EN: {
    easy: { name: 'Easy run', description: 'Conversational pace.' },
    intervals: {
      name: 'Intervals: 6 × 800 m',
      description:
        '20 min warm-up, 6 × 800 m at 5K pace, 2 min jog recoveries.',
    },
    tempo: {
      name: 'Tempo: 3 × 10 min',
      description: '3 × 10 min at threshold pace, 3 min recoveries.',
    },
    long: {
      name: 'Long run',
      description: 'Steady endurance, the last 15 minutes a little faster.',
    },
  },
  IT: {
    easy: {
      name: 'Corsa lenta',
      description: 'Ritmo facile, si riesce a parlare.',
    },
    intervals: {
      name: 'Ripetute: 6 × 800 m',
      description:
        '20 min di riscaldamento, 6 × 800 m a ritmo 5 km, 2 min di recupero di corsa lenta.',
    },
    tempo: {
      name: 'Tempo: 3 × 10 min',
      description: '3 × 10 min a ritmo soglia, 3 min di recupero.',
    },
    long: {
      name: 'Lungo',
      description:
        'Resistenza di base, gli ultimi 15 minuti un po’ più veloci.',
    },
  },
  ES: {
    easy: {
      name: 'Rodaje suave',
      description: 'Ritmo cómodo, se puede hablar.',
    },
    intervals: {
      name: 'Series: 6 × 800 m',
      description:
        '20 min de calentamiento, 6 × 800 m a ritmo de 5 km, 2 min de recuperación trotando.',
    },
    tempo: {
      name: 'Tempo: 3 × 10 min',
      description: '3 × 10 min a ritmo umbral, 3 min de recuperación.',
    },
    long: {
      name: 'Tirada larga',
      description:
        'Resistencia aeróbica, los últimos 15 minutos algo más rápido.',
    },
  },
  PT_BR: {
    easy: {
      name: 'Corrida leve',
      description: 'Ritmo confortável, dá para conversar.',
    },
    intervals: {
      name: 'Tiros: 6 × 800 m',
      description:
        '20 min de aquecimento, 6 × 800 m no ritmo de 5 km, 2 min de trote de recuperação.',
    },
    tempo: {
      name: 'Tempo: 3 × 10 min',
      description: '3 × 10 min no ritmo de limiar, 3 min de recuperação.',
    },
    long: {
      name: 'Longão',
      description:
        'Resistência aeróbica, os últimos 15 minutos um pouco mais rápido.',
    },
  },
  DE: {
    easy: {
      name: 'Lockerer Lauf',
      description: 'Lockeres Tempo, Unterhaltung möglich.',
    },
    intervals: {
      name: 'Intervalle: 6 × 800 m',
      description:
        '20 min Einlaufen, 6 × 800 m im 5-km-Tempo, 2 min Trabpause.',
    },
    tempo: {
      name: 'Tempolauf: 3 × 10 min',
      description: '3 × 10 min im Schwellentempo, 3 min Pause.',
    },
    long: {
      name: 'Langer Lauf',
      description:
        'Grundlagenausdauer, die letzten 15 Minuten etwas schneller.',
    },
  },
  PL: {
    easy: {
      name: 'Spokojne bieganie',
      description: 'Swobodne tempo, można rozmawiać.',
    },
    intervals: {
      name: 'Interwały: 6 × 800 m',
      description:
        '20 min rozgrzewki, 6 × 800 m w tempie na 5 km, 2 min truchtu w przerwach.',
    },
    tempo: {
      name: 'Tempo: 3 × 10 min',
      description: '3 × 10 min w tempie progowym, 3 min przerwy.',
    },
    long: {
      name: 'Długie wybieganie',
      description: 'Wytrzymałość tlenowa, ostatnie 15 minut nieco szybciej.',
    },
  },
  NL: {
    easy: {
      name: 'Rustige duurloop',
      description: 'Rustig tempo, praten lukt nog.',
    },
    intervals: {
      name: 'Intervallen: 6 × 800 m',
      description:
        '20 min inlopen, 6 × 800 m op 5 km-tempo, 2 min dribbelpauze.',
    },
    tempo: {
      name: 'Tempo: 3 × 10 min',
      description: '3 × 10 min op drempeltempo, 3 min pauze.',
    },
    long: {
      name: 'Lange duurloop',
      description: 'Basisuithouding, de laatste 15 minuten iets sneller.',
    },
  },
};

/** The same small variations for every demo: no Math.random in the data */
function wobble(seed: number, spread: number): number {
  const x = Math.sin(seed * 12.9898) * 43_758.5453;
  return 1 + (x - Math.floor(x) - 0.5) * 2 * spread;
}

/** Days of the recent dip: low HRV, short nights, a worse Hooper */
export const DEMO_DIP_DAYS = 5;

/**
 * Wellness of the demo, oldest first up to `today`: enough history for a
 * norm, then a dip of the last days, so the coach's views show signals.
 */
export function demoWellness(
  athleteId: number,
  today: string,
): Prisma.AthleteMetricCreateManyInput[] {
  const rows: Prisma.AthleteMetricCreateManyInput[] = [];
  const days = READINESS_HISTORY_DAYS;
  for (let index = 0; index < days; index++) {
    const day = addDaysToDateKey(today, index - (days - 1));
    const date = new Date(`${day}T00:00:00Z`);
    const dip = index >= days - DEMO_DIP_DAYS;
    // HRV and sleep move together over the week: lower after the hard days
    const week = Math.sin((index / 7) * 2 * Math.PI);
    const round = (value: number, digits: number) =>
      Math.round(value * 10 ** digits) / 10 ** digits;
    rows.push(
      {
        athleteId,
        type: 'HRV_LAST_NIGHT_AVG',
        date,
        value: Math.round(
          (dip ? 47 : 62 + 2.5 * week) * wobble(index + 500, 0.05),
        ),
      },
      {
        athleteId,
        type: 'HR_REST',
        date,
        value: Math.round(
          (dip ? 53 : HR_REST - week) * wobble(index + 600, 0.02),
        ),
      },
      {
        athleteId,
        type: 'SLEEP_DURATION',
        date,
        // Nights vary by half an hour or so: a short one is no outlier
        value: round(
          (dip ? 6.2 : 7.5 + 0.25 * week) * wobble(index + 700, 0.07),
          2,
        ),
      },
    );
    // Weighed every third day, slowly down over the block
    if (index % 3 === 0) {
      rows.push({
        athleteId,
        type: 'WEIGHT',
        date,
        value: round((68.6 - index * 0.008) * wobble(index + 800, 0.003), 1),
      });
    }
    // The Hooper questionnaire on Mondays and Thursdays
    const weekday = (date.getUTCDay() + 6) % 7;
    if (weekday === 0 || weekday === 3) {
      rows.push({
        athleteId,
        type: 'HOOPER_INDEX',
        date,
        value: dip ? 17 : Math.round(11 * wobble(index + 900, 0.12)),
      });
    }
  }
  return rows;
}

function mondayOf(date: Date): Date {
  const day = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  return new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY);
}

/**
 * The demo athlete a coach without athletes adds from their dashboard: a
 * real account, so every coach view works on it, marked by its owner. It
 * cannot sign in (no password), receives nothing (an address of a reserved
 * domain, every notification off), counts in no limit or statistic, and
 * goes with its coach's account.
 *
 * Created in the request: a few dozen rows in one transaction, cheaper than
 * a job and visible at once. The activities then go through the usual
 * processing jobs, as a history import, for the training load.
 */
/**
 * The digest the demo athlete comes with, written once: a coach sees what
 * the tool gives without a model being called for a made-up runner
 */
const DIGEST: Record<UserLanguage, AthleteDigest> = {
  FR: {
    headline:
      'Alex a tenu ses huit semaines, mais dort moins bien depuis cinq jours.',
    highlights: [
      'Les deux séances de qualité de la semaine sont faites, aux allures prévues.',
      'La sortie longue progresse sans que la fréquence cardiaque monte.',
    ],
    watch: [
      'Variabilité cardiaque et sommeil sous sa norme depuis cinq jours.',
    ],
    actions: [
      'Lui demander comment se passent ses nuits.',
      'Alléger la séance de fractionné si la baisse continue.',
    ],
  },
  EN: {
    headline:
      'Alex completed the eight weeks, but has been sleeping worse for five days.',
    highlights: [
      'Both quality sessions of the week are done, at the planned paces.',
      'The long run is getting longer without the heart rate rising.',
    ],
    watch: [
      "Heart rate variability and sleep below Alex's norm for five days.",
    ],
    actions: [
      'Ask how the nights are going.',
      'Ease the interval session if the dip goes on.',
    ],
  },
  IT: {
    headline:
      'Alex ha rispettato le otto settimane, ma dorme peggio da cinque giorni.',
    highlights: [
      'Le due sedute di qualità della settimana sono fatte, ai ritmi previsti.',
      'Il lungo cresce senza che la frequenza cardiaca salga.',
    ],
    watch: [
      'Variabilità cardiaca e sonno sotto la sua norma da cinque giorni.',
    ],
    actions: [
      'Chiedergli come vanno le notti.',
      'Alleggerire le ripetute se il calo continua.',
    ],
  },
  ES: {
    headline:
      'Alex ha cumplido sus ocho semanas, pero duerme peor desde hace cinco días.',
    highlights: [
      'Las dos sesiones de calidad de la semana están hechas, a los ritmos previstos.',
      'La tirada larga crece sin que suba la frecuencia cardíaca.',
    ],
    watch: [
      'Variabilidad cardíaca y sueño por debajo de su norma desde hace cinco días.',
    ],
    actions: [
      'Preguntarle cómo van sus noches.',
      'Aligerar las series si la bajada continúa.',
    ],
  },
  PT_BR: {
    headline: 'Alex cumpriu as oito semanas, mas dorme pior há cinco dias.',
    highlights: [
      'Os dois treinos de qualidade da semana foram feitos, nos ritmos previstos.',
      'O longo cresce sem a frequência cardíaca subir.',
    ],
    watch: ['Variabilidade cardíaca e sono abaixo da sua norma há cinco dias.'],
    actions: [
      'Perguntar como estão as noites.',
      'Aliviar o treino intervalado se a queda continuar.',
    ],
  },
  DE: {
    headline:
      'Alex hat die acht Wochen durchgezogen, schläft aber seit fünf Tagen schlechter.',
    highlights: [
      'Beide Qualitätseinheiten der Woche sind gemacht, im geplanten Tempo.',
      'Der lange Lauf wird länger, ohne dass die Herzfrequenz steigt.',
    ],
    watch: [
      'Herzfrequenzvariabilität und Schlaf seit fünf Tagen unter der eigenen Norm.',
    ],
    actions: [
      'Nachfragen, wie die Nächte laufen.',
      'Die Intervalle entschärfen, wenn der Rückgang anhält.',
    ],
  },
  PL: {
    headline: 'Alex zrealizował osiem tygodni, ale od pięciu dni śpi gorzej.',
    highlights: [
      'Oba treningi jakościowe tygodnia wykonane, w zaplanowanym tempie.',
      'Długie wybieganie rośnie bez wzrostu tętna.',
    ],
    watch: ['Zmienność tętna i sen poniżej jego normy od pięciu dni.'],
    actions: [
      'Zapytać, jak mijają noce.',
      'Złagodzić interwały, jeśli spadek się utrzyma.',
    ],
  },
  NL: {
    headline:
      'Alex hield de acht weken vol, maar slaapt sinds vijf dagen slechter.',
    highlights: [
      'Beide kwaliteitstrainingen van de week zijn gedaan, op het geplande tempo.',
      'De lange duurloop groeit zonder dat de hartslag stijgt.',
    ],
    watch: [
      'Hartslagvariabiliteit en slaap sinds vijf dagen onder de eigen norm.',
    ],
    actions: [
      'Vragen hoe de nachten gaan.',
      'De intervaltraining lichter maken als de dip aanhoudt.',
    ],
  },
};

@Injectable()
export class DemoAthleteService {
  private readonly logger = new Logger(DemoAthleteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accountDeletion: AccountDeletionService,
    private readonly queue: QueueService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  async add(coachUserId: number, now = new Date()): Promise<DemoAthleteDto> {
    const coach = await this.prisma.user.findUniqueOrThrow({
      where: { userId: coachUserId },
      select: { language: true, timeZone: true, unitSystem: true },
    });
    const texts = SESSIONS[coach.language];
    const token = randomBytes(12).toString('hex');

    const { athleteId, activities } = await this.prisma.$transaction(
      async (tx) => {
        // Two clicks at once make one demo
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${DEMO_LOCK}::int, ${coachUserId}::int)`;
        if (
          (await tx.coachAthlete.count({ where: { userId: coachUserId } })) > 0
        ) {
          throw new ConflictException('DEMO_ATHLETE_NEEDS_NO_ATHLETES');
        }
        const user = await tx.user.create({
          data: {
            email: demoEmail(token),
            // No password: sign-in refuses an account without one
            password: '',
            firstName: 'Alex',
            lastName: coach.language === 'FR' ? '(démo)' : '(demo)',
            roles: ['ATHLETE'],
            language: coach.language,
            timeZone: coach.timeZone,
            unitSystem: coach.unitSystem,
            demoOwnerId: coachUserId,
            trainingReminders: false,
            emailTips: false,
            emailRecap: false,
            emailWeekly: false,
            emailCoachWeekly: false,
            emailQuestionnaires: false,
            // Zones as any new athlete has: sessions typed in zones (Z2) work
            athlete: {
              create: { trainingZones: { create: defaultHeartrateZones() } },
            },
          },
          select: { athlete: { select: { athleteId: true } } },
        });
        const athleteId = user.athlete!.athleteId;
        await tx.coachAthlete.create({
          data: { userId: coachUserId, athleteId, origin: 'DEMO' },
        });
        const since = new Date(now.getTime() - DEMO_WEEKS * 7 * DAY);
        const today = zonedClock(now, validTimeZone(coach.timeZone)).date;
        await tx.athleteMetric.createMany({
          data: [
            { athleteId, type: 'HR_MAX', value: HR_MAX, date: since },
            ...demoWellness(athleteId, today),
          ],
        });
        // The dip as the automatic alerts saw it, already notified: no push
        await tx.coachMonitoringEpisode.createMany({
          data: (['HRV_LAST_NIGHT_AVG', 'SLEEP_DURATION'] as const).map(
            (metricKey) => ({
              coachUserId,
              athleteId,
              metricKey,
              level: 'ALERT' as const,
              startedOn: new Date(
                `${addDaysToDateKey(today, 1 - DEMO_DIP_DAYS)}T00:00:00Z`,
              ),
              notifiedAt: now,
            }),
          ),
        });
        // Kept as any digest the coach asked for: theirs to read, and to
        // write again once they have the tool and a model
        const digest: AthleteDigestResult = {
          ...DIGEST[coach.language],
          since: new Date(now.getTime() - 7 * DAY).toISOString(),
          until: now.toISOString(),
        };
        await tx.aiInsight.create({
          data: {
            userId: coachUserId,
            athleteId,
            kind: 'ATHLETE_DIGEST',
            subjectKey: `athlete:${athleteId}`,
            status: 'READY',
            result: digest,
            requestedAt: now,
          },
        });
        const activities = await this.createSessions(
          tx,
          athleteId,
          texts,
          token,
          now,
        );
        return { athleteId, activities };
      },
      { timeout: 30_000 },
    );

    for (const activity of activities) {
      await this.queue
        .addActivityProcessingJob(
          activity.eventActivityId,
          activity.eventId,
          true,
        )
        .catch((error: unknown) =>
          this.logger.warn(
            `Demo activity ${activity.eventActivityId} not queued: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
    }
    await this.analytics?.capture(coachUserId, 'demo_athlete_added', {
      activities: activities.length,
    });
    return { athleteId };
  }

  async remove(coachUserId: number): Promise<void> {
    const demos = await this.prisma.user.findMany({
      where: { demoOwnerId: coachUserId },
      select: { userId: true },
    });
    if (demos.length === 0) throw new NotFoundException();
    for (const demo of demos) await this.deleteDemo(demo.userId);
    await this.analytics?.capture(coachUserId, 'demo_athlete_removed');
  }

  /**
   * Removed right after it was added, the demo's activities are still being
   * processed: their writes can deadlock with the deletion, which then rolls
   * back and is tried again.
   */
  private async deleteDemo(userId: number): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.accountDeletion.deleteAccount(userId);
      } catch (error) {
        const deadlock =
          error instanceof Error && /40P01|deadlock/i.test(error.message);
        if (!deadlock || attempt >= DELETE_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 500));
      }
    }
  }

  /**
   * Eight weeks of a runner's training, done but for a few sessions, and the
   * current and next weeks planned.
   */
  private async createSessions(
    tx: Prisma.TransactionClient,
    athleteId: number,
    texts: Texts,
    token: string,
    now: Date,
  ): Promise<{ eventId: number; eventActivityId: number }[]> {
    const activities: { eventId: number; eventActivityId: number }[] = [];
    const firstMonday = new Date(
      mondayOf(now).getTime() - DEMO_WEEKS * 7 * DAY,
    );
    let n = 0;
    for (let week = 0; week < LOAD.length; week++) {
      for (const [kind, shape] of Object.entries(WEEK) as [
        SessionKind,
        SessionShape,
      ][]) {
        n++;
        const start = new Date(
          firstMonday.getTime() +
            (week * 7 + shape.day) * DAY +
            shape.hour * 60 * MINUTE,
        );
        const minutes = Math.round(shape.minutes * LOAD[week]);
        const planned = minutes * 60;
        // About one session in nine is missed, never two in a row. Done
        // means finished: a session still under way would end in the future
        const done =
          start.getTime() + planned * 1000 * 1.1 < now.getTime() && n % 9 !== 5;
        let relatedActivityId: number | null = null;
        if (done) {
          const movingTime = Math.round(planned * wobble(n, 0.06));
          const speed = shape.speed * wobble(n + 100, 0.03);
          const averageHeartrate = Math.round(
            HR_REST +
              (HR_MAX - HR_REST) * shape.hrReserve * wobble(n + 200, 0.02),
          );
          const event = await tx.event.create({
            data: {
              athleteId,
              type: 'ACTIVITY',
              name: texts[kind].name,
              startDate: start,
              endDate: new Date(start.getTime() + movingTime * 1000),
              activity: {
                create: {
                  externalId: `demo-${token}-${n}`,
                  sport: 'RUNNING',
                  distance: Math.round(movingTime * speed),
                  movingTime,
                  elevationGain: Math.round(60 * wobble(n + 300, 0.5)),
                  averageSpeed: speed,
                  maxSpeed: speed * 1.25,
                  averageHeartrate,
                  maxHeartrate: Math.min(HR_MAX, averageHeartrate + 14),
                  rpe: Math.round(shape.rpe * wobble(n + 400, 0.1) * 10) / 10,
                  // Nobody will answer the questions after the activity
                  feedbackSkipped: true,
                },
              },
            },
            select: {
              eventId: true,
              activity: { select: { eventActivityId: true } },
            },
          });
          relatedActivityId = event.activity!.eventActivityId;
          activities.push({
            eventId: event.eventId,
            eventActivityId: relatedActivityId,
          });
        }
        await tx.event.create({
          data: {
            athleteId,
            type: 'TRAINING',
            name: texts[kind].name,
            startDate: start,
            endDate: new Date(start.getTime() + planned * 1000),
            training: {
              create: {
                sport: 'RUNNING',
                description: texts[kind].description,
                goalDuration: planned,
                goalDistance: Math.round((planned * shape.speed) / 100) * 100,
                goalRpe: shape.rpe,
                relatedActivityId,
              },
            },
          },
        });
      }
    }
    return activities;
  }
}
