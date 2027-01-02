import client, { routes } from '@/utils/axios';

import {
  CompleteOnboardingDto,
  CreateAccountDto,
  EmailLanguage,
  OriginalFilesSummaryDto,
  PasswordResetDto,
  PasswordResetRequestDto,
  ReferralCodeDto,
  SignupAttribution,
  UpdateAccountDto,
  User,
} from '@openathlete/shared';

export class UserAPI {
  static async createAccount(body: CreateAccountDto): Promise<User> {
    const res = await client.post(routes.user.createAccount, body);
    return res.data;
  }

  static async updateAccount(body: UpdateAccountDto): Promise<User> {
    const res = await client.patch(routes.user.updateAccount, body);
    return res.data;
  }

  static async getMe(): Promise<User> {
    const res = await client.get(routes.user.getMe);
    return res.data;
  }

  static async updateLanguage(language: EmailLanguage): Promise<void> {
    await client.patch(routes.user.updateLanguage, { language });
  }

  static async passwordResetRequest(
    body: PasswordResetRequestDto,
  ): Promise<void> {
    await client.post(routes.user.passwordResetRequest, body);
  }

  static async passwordReset(body: PasswordResetDto): Promise<void> {
    await client.post(routes.user.passwordReset, body);
  }

  static async completeOnboarding(
    body: CompleteOnboardingDto,
  ): Promise<{ success: boolean }> {
    const res = await client.post(routes.user.completeOnboarding, body);
    return res.data;
  }

  static async updatePushToken(
    pushToken: string,
  ): Promise<{ success: boolean }> {
    const res = await client.patch(routes.user.updatePushToken, { pushToken });
    return res.data;
  }

  /** With the session being closed, no longer in storage when this leaves */
  static async removePushToken(
    pushToken: string,
    accessToken: string,
  ): Promise<void> {
    await client.delete(routes.user.updatePushToken, {
      data: { pushToken },
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  }

  /** All of the user's data as a JSON file (GDPR portability). */
  static async exportData(includeStreams: boolean): Promise<Blob> {
    const res = await client.get(routes.user.exportData, {
      params: { includeStreams },
      responseType: 'blob',
    });
    return res.data;
  }

  static async getOriginalFilesSummary(): Promise<OriginalFilesSummaryDto> {
    const res = await client.get(routes.user.originalFilesSummary);
    return res.data;
  }

  /** The files the user's activities were imported from, as a ZIP archive. */
  static async exportOriginalFiles(): Promise<Blob> {
    const res = await client.get(routes.user.originalFiles, {
      responseType: 'blob',
    });
    return res.data;
  }

  static async setAnalyticsConsent(granted: boolean): Promise<void> {
    await client.put(routes.user.analyticsConsent, { granted });
  }

  static async recordSignupAttribution(
    attribution: SignupAttribution,
  ): Promise<void> {
    await client.put(routes.user.signupAttribution, attribution);
  }

  static async getReferralCode(): Promise<ReferralCodeDto> {
    const res = await client.get(routes.user.referralCode);
    return res.data;
  }

  static async deleteAccount(): Promise<{ success: boolean }> {
    const res = await client.delete(routes.user.deleteAccount);
    return res.data;
  }
}
