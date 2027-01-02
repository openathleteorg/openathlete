import client, { routes } from '@/utils/axios';

import {
  CoachDashboardResponseDto,
  CoachGettingStartedDto,
  DemoAthleteDto,
  GettingStartedStep,
  MetricThresholdDto,
  MonitoringViewDto,
  SetMetricThresholdsDto,
  StaffReportDto,
} from '@openathlete/shared';

export class CoachAPI {
  static async getDashboard(
    start?: Date,
    end?: Date,
    comparePrevious = false,
  ): Promise<CoachDashboardResponseDto> {
    const res = await client.get(
      routes.coach.dashboard(
        start?.toISOString(),
        end?.toISOString(),
        comparePrevious,
      ),
    );
    return res.data;
  }

  /** The athlete's planned calendar as a JSON file, for the coach to keep */
  static async exportCalendar(athleteId: number): Promise<Blob> {
    const res = await client.get(routes.coach.calendarExport(athleteId), {
      responseType: 'blob',
    });
    return res.data;
  }

  static async getGettingStarted(): Promise<CoachGettingStartedDto> {
    return (await client.get(routes.coach.gettingStarted)).data;
  }

  static async skipGettingStartedStep(
    step: GettingStartedStep,
  ): Promise<CoachGettingStartedDto> {
    return (await client.post(routes.coach.gettingStartedSkip, { step })).data;
  }

  static async addDemoAthlete(): Promise<DemoAthleteDto> {
    return (await client.post(routes.coach.demoAthlete)).data;
  }

  static async remindToConnect(
    athleteId: number,
  ): Promise<{ remindedAt: string }> {
    return (await client.post(routes.coach.connectReminder(athleteId))).data;
  }

  static async removeDemoAthlete(): Promise<void> {
    await client.delete(routes.coach.demoAthlete);
  }

  /** The coach saw the athlete's signals: they fade until they change */
  static async getMonitoring(
    athleteId: number,
    from: string,
    to: string,
  ): Promise<MonitoringViewDto> {
    const res = await client.get(routes.coach.monitoring(athleteId, from, to));
    return res.data;
  }

  /** The staff's weekly point; the last finished week without one */
  static async getStaffReport(week?: string): Promise<StaffReportDto> {
    const res = await client.get(routes.coach.staffReport(week));
    return res.data;
  }

  static async acknowledgeReadiness(athleteId: number): Promise<void> {
    await client.post(routes.coach.acknowledgeReadiness(athleteId));
  }

  static async getThresholds(): Promise<MetricThresholdDto[]> {
    return (await client.get(routes.coach.thresholds)).data;
  }

  static async setThresholds(
    body: SetMetricThresholdsDto,
  ): Promise<MetricThresholdDto[]> {
    return (await client.put(routes.coach.thresholds, body)).data;
  }

  static async deleteThreshold(metricThresholdId: number): Promise<void> {
    await client.delete(routes.coach.threshold(metricThresholdId));
  }

  static async getPendingInvitations(): Promise<
    Array<{
      coachInvitationId: number;
      email: string;
      /** The athlete's name is kept until the coach confirms their address */
      emailUnconfirmed?: boolean;
      status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
      athleteUserId: number;
      coachUserId: number | null;
      athleteUser: {
        userId: number;
        firstName: string;
        lastName: string;
        email: string;
      };
      createdAt: string;
      updatedAt: string;
    }>
  > {
    const res = await client.get(routes.coach.getPendingInvitations);
    return res.data;
  }

  /** The token of the invitation email proves who reads the mailbox */
  static async confirmInvitationEmail(token: string): Promise<void> {
    await client.post(routes.coach.confirmInvitationEmail, { token });
  }

  static async acceptInvitation(invitationId: number): Promise<void> {
    await client.post(routes.coach.acceptInvitation(invitationId));
  }

  static async rejectInvitation(invitationId: number): Promise<void> {
    await client.post(routes.coach.rejectInvitation(invitationId));
  }
}
