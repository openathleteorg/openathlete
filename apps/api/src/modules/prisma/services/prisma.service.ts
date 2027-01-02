import { Injectable, OnModuleInit, Optional } from '@nestjs/common';

import { Athlete, Prisma, PrismaClient, User } from '@openathlete/database';

/**
 * Columns no query returns unless it selects them: a response built from a
 * whole user row can then never carry the password hash or the device's
 * push token, nor one built from an athlete row the token of their calendar
 * feed, which reads the calendar without signing in. Password checks, push
 * delivery and the feed select them explicitly.
 */
const OMIT = {
  user: { password: true, pushToken: true },
  athlete: { calendarFeedToken: true },
} as const satisfies Prisma.GlobalOmitConfig;

type ClientOptions = Omit<Prisma.PrismaClientOptions, 'omit'>;

/** A user row as queries return it, without the omitted columns. */
export type UserRow = Omit<User, keyof typeof OMIT.user>;

/** An athlete row as queries return it, without the omitted column. */
export type AthleteRow = Omit<Athlete, keyof typeof OMIT.athlete>;

@Injectable()
export class PrismaService
  extends PrismaClient<{ omit: typeof OMIT }>
  implements OnModuleInit
{
  // Nest builds it without options; integration tests pass a database URL
  constructor(@Optional() options?: ClientOptions) {
    super({ ...options, omit: OMIT });
  }

  async onModuleInit() {
    await this.$connect();
  }
}

/** The client inside `$transaction`, with the same omitted columns. */
export type PrismaTx = Omit<
  PrismaService,
  | '$connect'
  | '$disconnect'
  | '$on'
  | '$transaction'
  | '$extends'
  | 'onModuleInit'
>;
