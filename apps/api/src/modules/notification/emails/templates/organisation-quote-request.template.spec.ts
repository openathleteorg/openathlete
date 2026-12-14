import { buildOrganisationQuoteRequestEmail } from './organisation-quote-request.template';

const request = { email: 'head@example.com', athletes: 420, coaches: 12 };

describe('organisation quote request email', () => {
  it('gives the public price of the tier that takes the athletes', () => {
    const { text } = buildOrganisationQuoteRequestEmail({
      ...request,
      organisation: 'Mile High Coaching',
      locale: 'en',
      language: 'EN',
    });

    expect(text).toContain('Email: head@example.com');
    expect(text).toContain('Structure: Mile High Coaching');
    expect(text).toContain('Athletes: 420');
    expect(text).toContain('Coaches: 12');
    expect(text).toContain(
      'Public tier: Up to 600 athletes: €525 or $605 a month, before VAT',
    );
  });

  it('prices nothing beyond the last tier', () => {
    const { text } = buildOrganisationQuoteRequestEmail({
      ...request,
      athletes: 1500,
      language: 'FR',
    });

    expect(text).toContain('Palier public: Au-delà du dernier palier');
    expect(text).not.toContain('Structure');
  });

  it('escapes what the visitor typed', () => {
    const { html } = buildOrganisationQuoteRequestEmail({
      ...request,
      organisation: '<img src=x onerror=alert(1)>',
    });

    expect(html).not.toContain('<img src=x');
  });
});
