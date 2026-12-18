import {
  BadRequestException,
  ConflictException,
  HttpException,
} from '@nestjs/common';

import {
  ATHLETE_LIMIT_REACHED_ERROR,
  INVITE_ATHLETE_RESULT,
  InviteAthleteResult,
} from '@openathlete/shared';

type RefusalCode = Exclude<InviteAthleteResult, 'INVITED'>;

/*
 * The exceptions a single invitation throws carry the code of the bulk
 * results. Their HTTP body is the one of the plain Nest exception, so the
 * single endpoint answers as before.
 */

export class InvitationConflictException extends ConflictException {
  constructor(
    message: string,
    readonly code: RefusalCode,
  ) {
    super(message);
  }
}

export class InvitationBadRequestException extends BadRequestException {
  constructor(
    message: string,
    readonly code: RefusalCode,
  ) {
    super(message);
  }
}

/** The bulk result code of an error thrown while inviting one address */
export function invitationRefusalCode(error: unknown): RefusalCode {
  if (
    error instanceof InvitationConflictException ||
    error instanceof InvitationBadRequestException
  ) {
    return error.code;
  }
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (
      typeof body === 'object' &&
      body !== null &&
      'code' in body &&
      body.code === ATHLETE_LIMIT_REACHED_ERROR
    ) {
      return INVITE_ATHLETE_RESULT.ATHLETE_LIMIT_REACHED;
    }
  }
  return INVITE_ATHLETE_RESULT.ERROR;
}
