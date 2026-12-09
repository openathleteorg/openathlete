import { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';

import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import {
  EmailTransportService,
  emailTransportKind,
} from './email-transport.service';

// The parsed configuration: SMTP_PORT is a number, SMTP_SECURE a boolean
function createService(env: Partial<ApiEnvSchemaType>) {
  const config = {
    get: (key: keyof ApiEnvSchemaType) => env[key],
  } as unknown as ConfigService;
  return new EmailTransportService(config as never);
}

const email = { to: 'athlete@example.com', subject: 'Hi', html: '<p>Hi</p>' };

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('EmailTransportService', () => {
  it('is disabled and sends nothing without Brevo or SMTP', async () => {
    const service = createService({});

    expect(service.isEnabled()).toBe(false);
    await expect(service.send(email)).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never writes to a demo athlete, whatever asks for it', async () => {
    const service = createService({ BREVO_API_KEY: 'key' });

    await expect(
      service.send({ ...email, to: 'Demo-abc@demo.invalid' }),
    ).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts the email to Brevo', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
    const service = createService({
      BREVO_API_KEY: 'key',
      BREVO_FROM_EMAIL: 'team@example.com',
    });

    await expect(
      service.send({ ...email, senderName: 'OpenAthlete' }),
    ).resolves.toBe(true);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers).toMatchObject({ 'api-key': 'key' });
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { email: 'team@example.com', name: 'OpenAthlete' },
      to: [{ email: 'athlete@example.com' }],
      subject: 'Hi',
      htmlContent: '<p>Hi</p>',
    });
  });

  it('sends the text part, the reply address, the sender name and headers to Brevo', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
    const service = createService({
      BREVO_API_KEY: 'key',
      EMAIL_FROM: 'tristan@example.com',
      EMAIL_FROM_NAME: 'Tristan · OpenAthlete',
      EMAIL_REPLY_TO: 'hello@example.com',
    });

    await service.send({
      ...email,
      text: 'Hi',
      headers: { 'List-Unsubscribe': '<https://x.org/u>' },
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { email: 'tristan@example.com', name: 'Tristan · OpenAthlete' },
      to: [{ email: 'athlete@example.com' }],
      replyTo: { email: 'hello@example.com' },
      subject: 'Hi',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
      headers: { 'List-Unsubscribe': '<https://x.org/u>' },
    });
  });

  it('falls back to the default sender address', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
    await createService({ BREVO_API_KEY: 'key' }).send(email);

    const body = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string,
    );
    expect(body.sender.email).toBe('noreply@openathlete.org');
  });

  it('throws when Brevo rejects the request', async () => {
    fetchMock.mockResolvedValue(
      new Response('{"message":"unauthorized"}', { status: 401 }),
    );

    await expect(
      createService({ BREVO_API_KEY: 'bad' }).send(email),
    ).rejects.toThrow('HTTP 401');
  });

  it('prefers EMAIL_FROM as the sender address', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
    await createService({
      BREVO_API_KEY: 'key',
      BREVO_FROM_EMAIL: 'old@example.com',
      EMAIL_FROM: 'team@example.com',
    }).send(email);

    const body = JSON.parse(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string,
    );
    expect(body.sender.email).toBe('team@example.com');
  });
});

describe('EmailTransportService through Resend', () => {
  it('wins over Brevo and SMTP', () => {
    expect(
      emailTransportKind(
        (key) =>
          ({ RESEND_API_KEY: 'r', BREVO_API_KEY: 'b', SMTP_HOST: 's' })[
            key as string
          ] as never,
      ),
    ).toBe('resend');
  });

  it('posts the email with its tag, headers and idempotency key', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    const service = createService({
      RESEND_API_KEY: 're_key',
      EMAIL_FROM: 'team@example.com',
      EMAIL_FROM_NAME: 'OpenAthlete',
      EMAIL_REPLY_TO: 'hello@example.com',
    });

    await expect(
      service.send({
        ...email,
        text: 'Hi',
        headers: { 'List-Unsubscribe': '<https://x.org/u>' },
        kind: 'weekly recap',
        idempotencyKey: 'lifecycle-12',
      }),
    ).resolves.toBe(true);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers).toMatchObject({
      authorization: 'Bearer re_key',
      'idempotency-key': 'lifecycle-12',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      from: 'OpenAthlete <team@example.com>',
      to: ['athlete@example.com'],
      reply_to: 'hello@example.com',
      subject: 'Hi',
      html: '<p>Hi</p>',
      text: 'Hi',
      headers: { 'List-Unsubscribe': '<https://x.org/u>' },
      tags: [{ name: 'kind', value: 'weekly_recap' }],
    });
  });

  it("sends answers to the email's own reply address when it has one", async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    const service = createService({
      RESEND_API_KEY: 'k',
      EMAIL_REPLY_TO: 'hello@example.com',
    });

    await service.send({ ...email, replyTo: 'runner@example.com' });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({
      reply_to: 'runner@example.com',
    });
  });

  it('retries after a 429, as told by retry-after', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response('{}', { status: 429, headers: { 'retry-after': '1' } }),
      )
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const started = Date.now();

    await createService({ RESEND_API_KEY: 'k' }).send(email);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(Date.now() - started).toBeGreaterThanOrEqual(950);
  });

  it('spaces the requests out', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response('{}', { status: 200 })),
    );
    const service = createService({ RESEND_API_KEY: 'k' });
    const started = Date.now();

    await Promise.all([1, 2, 3].map(() => service.send(email)));

    expect(Date.now() - started).toBeGreaterThanOrEqual(450);
  });

  it('throws when Resend rejects the email', async () => {
    fetchMock.mockResolvedValue(new Response('{"name":"x"}', { status: 422 }));
    await expect(
      createService({ RESEND_API_KEY: 'k' }).send(email),
    ).rejects.toThrow('HTTP 422');
  });
});

// A real SMTP server on a local port, so the test covers the whole exchange
describe('EmailTransportService over SMTP', () => {
  let server: SMTPServer;
  let port: number;
  const received: { from?: string; to: string[]; data: string }[] = [];
  const logins: { username?: string; password?: string }[] = [];

  beforeAll(async () => {
    server = new SMTPServer({
      // Plain text on localhost: no certificate to trust in the test
      disabledCommands: ['STARTTLS'],
      allowInsecureAuth: true,
      authOptional: true,
      logger: false,
      onAuth(auth, _session, callback) {
        // smtp-server 3.21 types both as possibly null
        logins.push({
          username: auth.username ?? undefined,
          password: auth.password ?? undefined,
        });
        if (auth.password !== 'secret') {
          return callback(new Error('Invalid username or password'));
        }
        callback(null, { user: auth.username });
      },
      onData(stream, session, callback) {
        let data = '';
        stream.on('data', (chunk: Buffer) => (data += chunk.toString()));
        stream.on('end', () => {
          received.push({
            from: session.envelope.mailFrom
              ? session.envelope.mailFrom.address
              : undefined,
            to: session.envelope.rcptTo.map((rcpt) => rcpt.address),
            data,
          });
          callback();
        });
      },
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    port = (server.server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(resolve)));

  beforeEach(() => {
    received.length = 0;
    logins.length = 0;
  });

  const smtpEnv = (
    extra: Partial<ApiEnvSchemaType> = {},
  ): Partial<ApiEnvSchemaType> => ({
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: port,
    SMTP_SECURE: false,
    EMAIL_FROM: 'team@example.com',
    ...extra,
  });

  it('delivers the email to the SMTP server', async () => {
    const service = createService(smtpEnv());
    expect(service.isEnabled()).toBe(true);

    await expect(
      service.send({ ...email, senderName: 'OpenAthlete' }),
    ).resolves.toBe(true);

    expect(received).toHaveLength(1);
    expect(received[0].from).toBe('team@example.com');
    expect(received[0].to).toEqual(['athlete@example.com']);
    expect(received[0].data).toContain('From: OpenAthlete <team@example.com>');
    expect(received[0].data).toContain('Subject: Hi');
    expect(received[0].data).toContain('<p>Hi</p>');
    expect(logins).toEqual([]);
  });

  it('names the sender, and passes the reply address, text and headers over SMTP', async () => {
    await createService(
      smtpEnv({
        EMAIL_FROM_NAME: 'Tristan',
        EMAIL_REPLY_TO: 'hello@example.com',
      }),
    ).send({
      ...email,
      text: 'Plain hi',
      headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    });

    const data = received[0].data;
    expect(data).toContain('From: Tristan <team@example.com>');
    expect(data).toContain('Reply-To: hello@example.com');
    expect(data).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
    expect(data).toContain('Plain hi');
  });

  it('signs in when credentials are set', async () => {
    await createService(
      smtpEnv({ SMTP_USER: 'mailer', SMTP_PASSWORD: 'secret' }),
    ).send(email);

    expect(logins).toEqual([{ username: 'mailer', password: 'secret' }]);
    expect(received).toHaveLength(1);
  });

  it('throws when the server refuses the credentials', async () => {
    await expect(
      createService(
        smtpEnv({ SMTP_USER: 'mailer', SMTP_PASSWORD: 'wrong' }),
      ).send(email),
    ).rejects.toThrow();
    expect(received).toEqual([]);
  });

  it('uses Brevo when both are configured', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
    await createService(smtpEnv({ BREVO_API_KEY: 'key' })).send(email);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(received).toEqual([]);
  });
});
