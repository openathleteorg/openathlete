import { EmailLanguage, emailLibrary } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { EmailTransportService } from './email-transport.service';
import { NotificationService } from './notification.service';

function setup(account: { language: EmailLanguage } | null) {
  const transport = { isEnabled: () => true, send: jest.fn() };
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(account) },
  };
  const service = new NotificationService(
    transport as unknown as EmailTransportService,
    prisma as unknown as PrismaService,
  );
  const sendInvitation = (language?: EmailLanguage) =>
    service.sendEmail({
      // Its subject is the fixed one of its language
      type: 'athlete-invitation-existing',
      to: 'new@example.com',
      params: { coachName: 'Ana Lopez', url: 'http://localhost/invite' },
      language,
    });
  const sent = () =>
    transport.send.mock.calls[0][0] as { subject: string; html: string };
  return { sendInvitation, sent };
}

const subjects = emailLibrary['athlete-invitation-existing'].defaultSubject;

describe('NotificationService.sendEmail language', () => {
  it("writes in the recipient's saved language", async () => {
    const { sendInvitation, sent } = setup({ language: 'IT' });
    await sendInvitation('ES');
    expect(sent().subject).toBe(subjects.IT);
    expect(sent().html).toContain('<html lang="it">');
  });

  it('writes in Brazilian Portuguese for a PT_BR recipient', async () => {
    const { sendInvitation, sent } = setup({ language: 'PT_BR' });
    await sendInvitation();
    expect(sent().subject).toBe(subjects.PT_BR);
    expect(sent().html).toContain('<html lang="pt-BR">');
  });

  it('writes in German for a DE recipient', async () => {
    const { sendInvitation, sent } = setup({ language: 'DE' });
    await sendInvitation();
    expect(sent().subject).toBe(subjects.DE);
    expect(sent().html).toContain('<html lang="de">');
  });

  it.each([
    ['PL', 'pl'],
    ['NL', 'nl'],
  ] as const)(
    'writes in the language of a %s recipient',
    async (language, lang) => {
      const { sendInvitation, sent } = setup({ language });
      await sendInvitation();
      expect(sent().subject).toBe(subjects[language]);
      expect(sent().html).toContain(`<html lang="${lang}">`);
    },
  );

  it("uses the payload's language when the recipient has no account", async () => {
    const { sendInvitation, sent } = setup(null);
    await sendInvitation('ES');
    expect(sent().subject).toBe(subjects.ES);
    expect(sent().html).toContain('<html lang="es">');
  });

  it('falls back to French without either', async () => {
    const { sendInvitation, sent } = setup(null);
    await sendInvitation();
    expect(sent().subject).toBe(subjects.FR);
    expect(sent().html).toContain('<html lang="fr">');
  });
});

describe('NotificationService.sendEmail reply address', () => {
  it('passes the reply address of the send to the transport', async () => {
    const transport = { isEnabled: () => true, send: jest.fn() };
    const service = new NotificationService(
      transport as unknown as EmailTransportService,
      {
        user: { findUnique: jest.fn().mockResolvedValue(null) },
      } as unknown as PrismaService,
    );

    await service.sendEmail({
      type: 'signup-notification',
      to: 'team@example.com',
      params: { email: 'runner@example.com' },
      replyTo: 'runner@example.com',
    });

    expect(transport.send).toHaveBeenCalledWith(
      expect.objectContaining({ replyTo: 'runner@example.com' }),
    );
  });
});

describe('NotificationService.sendEmail subject', () => {
  it('takes the subject a template writes, here who invites', async () => {
    const transport = { isEnabled: () => true, send: jest.fn() };
    const service = new NotificationService(
      transport as unknown as EmailTransportService,
      {
        user: { findUnique: jest.fn().mockResolvedValue(null) },
      } as unknown as PrismaService,
    );
    await service.sendEmail({
      type: 'athlete-invitation',
      to: 'new@example.com',
      params: { coachName: 'Ana Lopez', url: 'http://localhost/invite' },
      language: 'EN',
    });
    expect(transport.send.mock.calls[0][0].subject).toBe(
      'Ana Lopez invites you to join OpenAthlete',
    );
  });
});
