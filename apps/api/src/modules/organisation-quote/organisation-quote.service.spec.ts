import { ServiceUnavailableException } from '@nestjs/common';

import { OrganisationQuoteService } from './organisation-quote.service';

const request = { email: 'head@example.com', athletes: 420, coaches: 12 };

function setup(env: Record<string, string>) {
  const emit = jest.fn();
  const service = new OrganisationQuoteService(
    { get: (key: string) => env[key] } as never,
    { emit } as never,
  );
  return { service, emit };
}

describe('OrganisationQuoteService', () => {
  it('emails the team, who answer the structure by replying', () => {
    const { service, emit } = setup({
      ORGANISATION_QUOTE_NOTIFY_EMAIL: 'team@example.org',
      SMTP_HOST: 'smtp.example.org',
    });

    service.request(request);

    expect(emit.mock.calls[0][1].payload).toEqual({
      type: 'organisation-quote-request',
      to: 'team@example.org',
      replyTo: 'head@example.com',
      params: request,
    });
  });

  it.each([
    ['no address to notify', { SMTP_HOST: 'smtp.example.org' }],
    [
      'no email transport',
      { ORGANISATION_QUOTE_NOTIFY_EMAIL: 'team@example.org' },
    ],
  ])('answers 503 and sends nothing with %s', (_, env) => {
    const { service, emit } = setup(env);

    expect(() => service.request(request)).toThrow(ServiceUnavailableException);
    expect(emit).not.toHaveBeenCalled();
  });
});
