import client, { routes } from '@/utils/axios';

import {
  AcceptAthleteInvitationResponseDto,
  Athlete,
  AthleteSettings,
  GarminDataAthletes,
  InviteAthletesDto,
  InviteAthletesResponseDto,
  InviteCoachDto,
  TrainingZone,
  TrainingZoneValue,
  UpdateAthleteSettingsDto,
  User,
} from '@openathlete/shared';

/** The club that made a coach-athlete link, and ends it */
export type LinkClub = { clubId: number; name: string };

export class AthleteAPI {
  static async getMyAthlete(): Promise<
    Athlete & {
      trainingZones: (TrainingZone & {
        values: TrainingZoneValue[];
      })[];
    }
  > {
    const res = await client.get(routes.athlete.getMyAthlete);
    return res.data;
  }

  static async getCoachedAthletes(): Promise<
    (Athlete & {
      trainingZones: (TrainingZone & {
        values: TrainingZoneValue[];
      })[];
      /** The club through which the coach coaches the athlete, if any */
      club: LinkClub | null;
    })[]
  > {
    const res = await client.get(routes.athlete.getCoachedAthletes);
    return res.data;
  }

  static async getGarminData(): Promise<GarminDataAthletes> {
    const res = await client.get(routes.athlete.getGarminData);
    return res.data;
  }

  static async getMyCoaches(): Promise<(User & { club: LinkClub | null })[]> {
    const res = await client.get(routes.athlete.getCoaches);
    return res.data;
  }

  static async inviteCoach(body: InviteCoachDto): Promise<void> {
    await client.post(routes.athlete.inviteCoach, body);
  }

  static async inviteAthlete(body: InviteCoachDto): Promise<void> {
    await client.post(routes.athlete.inviteAthlete, body);
  }

  static async inviteAthletes(
    body: InviteAthletesDto,
  ): Promise<InviteAthletesResponseDto> {
    const res = await client.post(routes.athlete.inviteAthletes, body);
    return res.data;
  }

  static async removeAthlete(athleteId: number): Promise<void> {
    await client.delete(routes.athlete.removeAthlete(athleteId));
  }

  static async removeCoach(coachId: number): Promise<void> {
    await client.delete(routes.athlete.removeCoach(coachId));
  }

  static async getAthleteSettings(athleteId: number): Promise<AthleteSettings> {
    const res = await client.get(routes.athlete.getAthleteSettings(athleteId));
    return res.data;
  }

  static async updateAthleteSettings(
    athleteId: number,
    body: UpdateAthleteSettingsDto,
  ): Promise<AthleteSettings> {
    const res = await client.patch(
      routes.athlete.updateAthleteSettings(athleteId),
      body,
    );
    return res.data;
  }

  static async getPendingInvitations(): Promise<
    Array<{
      athleteInvitationId: number;
      email: string;
      token: string | null;
      status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | null;
      userId: number;
      user: {
        userId: number;
        firstName: string;
        lastName: string;
        email: string;
      };
      createdAt: string;
      updatedAt: string;
    }>
  > {
    const res = await client.get(routes.athlete.getPendingInvitations);
    return res.data;
  }

  static async getSentAthleteInvitations(): Promise<
    Array<{
      athleteInvitationId: number;
      email: string;
      token: string | null;
      status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | null;
      /** The last reminder, automatic or sent again by the coach */
      remindedAt: string | null;
      /** The invitee asked for no more emails about it */
      remindersStoppedAt: string | null;
      createdAt: string;
      updatedAt: string;
    }>
  > {
    const res = await client.get(routes.athlete.getSentAthleteInvitations);
    return res.data;
  }

  static async resendAthleteInvitation(
    invitationId: number,
  ): Promise<{ remindedAt: string }> {
    return (
      await client.post(routes.athlete.resendAthleteInvitation(invitationId))
    ).data;
  }

  static async cancelAthleteInvitation(invitationId: number): Promise<void> {
    await client.delete(routes.athlete.cancelAthleteInvitation(invitationId));
  }

  static async getSentCoachInvitations(): Promise<
    Array<{
      coachInvitationId: number;
      /** An answer kept until the coach has room: `email` is their name */
      awaitingCapacity: boolean;
      email: string;
      token: string | null;
      status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
      createdAt: string;
      updatedAt: string;
    }>
  > {
    const res = await client.get(routes.athlete.getSentCoachInvitations);
    return res.data;
  }

  static async cancelCoachInvitation(invitationId: number): Promise<void> {
    await client.delete(routes.athlete.cancelCoachInvitation(invitationId));
  }

  static async acceptInvitation(
    invitationId: number,
  ): Promise<AcceptAthleteInvitationResponseDto> {
    const res = await client.post(
      routes.athlete.acceptInvitation(invitationId),
    );
    return res.data;
  }

  static async rejectInvitation(invitationId: number): Promise<void> {
    await client.post(routes.athlete.rejectInvitation(invitationId));
  }
}
