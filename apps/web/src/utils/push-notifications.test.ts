import { beforeEach, describe, expect, it, vi } from 'vitest';

const plugin = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  addListener: vi.fn(),
  register: vi.fn(),
  unregister: vi.fn().mockResolvedValue(undefined),
}));
const api = vi.hoisted(() => ({
  updatePushToken: vi.fn().mockResolvedValue({ success: true }),
  removePushToken: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: plugin,
}));
vi.mock('./capacitor', () => ({ isCapacitor: () => true }));
vi.mock('./auth', () => ({
  getAccessToken: vi.fn().mockResolvedValue({ accessToken: 'session' }),
  isValidToken: () => true,
}));
vi.mock('./local-storage', () => ({
  ACCESS_TOKEN: 'access_token',
  getItem: () => 'session',
}));
vi.mock('@/api/user/user.api', () => ({ UserAPI: api }));

describe('push notifications', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('never shows the system prompt at startup', async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: 'prompt' });
    const { initializePushNotifications } =
      await import('./push-notifications');

    await initializePushNotifications();

    expect(plugin.requestPermissions).not.toHaveBeenCalled();
    expect(plugin.register).not.toHaveBeenCalled();
  });

  it('registers a device that already allows notifications', async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    const { initializePushNotifications } =
      await import('./push-notifications');

    await initializePushNotifications();
    await initializePushNotifications();

    expect(plugin.register).toHaveBeenCalledTimes(2);
    expect(plugin.addListener).toHaveBeenCalledTimes(2);
  });

  it('asks when the user turns them on', async () => {
    plugin.requestPermissions.mockResolvedValue({ receive: 'granted' });
    const { enablePushNotifications } = await import('./push-notifications');

    await expect(enablePushNotifications()).resolves.toBe('granted');
    expect(plugin.register).toHaveBeenCalledOnce();
  });

  it('forgets the device when signing out, with the session being closed', async () => {
    const fcm = `${'d'.repeat(22)}:APA91b${'x_-'.repeat(46)}`;
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
    const { initializePushNotifications, unregisterPushNotifications } =
      await import('./push-notifications');
    await initializePushNotifications();
    const [, registered] = plugin.addListener.mock.calls.find(
      ([name]) => name === 'registration',
    )!;
    await registered({ value: fcm });

    unregisterPushNotifications();

    expect(api.removePushToken).toHaveBeenCalledWith(fcm, 'session');
    expect(plugin.unregister).toHaveBeenCalledOnce();
  });

  describe('token decoding', () => {
    const fcm = `${'d'.repeat(22)}:APA91b${'x_-'.repeat(46)}`;
    const hex = (text: string) =>
      [...text]
        .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
        .join('');

    it('keeps an FCM token as it is', async () => {
      const { validateAndDecodeToken } = await import('./push-notifications');
      expect(validateAndDecodeToken(fcm)).toBe(fcm);
    });

    it('decodes an FCM token sent as hex by iOS', async () => {
      const { validateAndDecodeToken } = await import('./push-notifications');
      expect(validateAndDecodeToken(hex(fcm))).toBe(fcm);
    });

    it('decodes the upper-case hex iOS sends, which also reads as base64', async () => {
      const { validateAndDecodeToken } = await import('./push-notifications');
      // "4C30" is base64 for a dash: read as base64, the token was dropped
      const token = `L0${fcm}`;
      expect(validateAndDecodeToken(hex(token).toUpperCase())).toBe(token);
    });

    it('drops a device token that decodes to binary bytes', async () => {
      const { validateAndDecodeToken } = await import('./push-notifications');
      // 80 bytes of an APNs token, with a NUL and a dash once decoded
      const apns = `2d00${'a3'.repeat(78)}`;
      expect(validateAndDecodeToken(apns)).toBeNull();
      expect(validateAndDecodeToken('ab'.repeat(32))).toBeNull();
    });
  });

  it('opens the athlete a monitoring alert is about, and nothing else', async () => {
    const { pushTapPath } = await import('./push-notifications');
    expect(pushTapPath({ type: 'monitoring_alert', athleteId: '12' })).toBe(
      '/dashboard/coach?readiness=12',
    );
    expect(pushTapPath({ type: 'metric_threshold', athleteId: '12' })).toBe(
      null,
    );
    expect(pushTapPath({ type: 'monitoring_alert' })).toBe(null);
    expect(pushTapPath({ type: 'weekly_review', week: '2026-12-07' })).toBe(
      '/dashboard/today',
    );
    expect(
      pushTapPath({ type: 'workout_export_targets_lost', eventId: '42' }),
    ).toBe('/dashboard/calendar?event=42');
    expect(pushTapPath({ type: 'workout_export_targets_lost' })).toBeNull();
    expect(pushTapPath(undefined)).toBe(null);
  });

  it('opens the club whose session skipped members', async () => {
    const { pushTapPath } = await import('./push-notifications');
    expect(
      pushTapPath({
        type: 'club_session_skipped',
        clubId: '7',
      }),
    ).toBe('/dashboard/settings?tab=clubs&club=7');
  });

  it('opens the list of clubs when the skips span several', async () => {
    const { pushTapPath } = await import('./push-notifications');
    expect(pushTapPath({ type: 'club_session_skipped' })).toBe(
      '/dashboard/settings?tab=clubs',
    );
  });
});
