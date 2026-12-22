import { updateAccountDtoSchema } from '@openathlete/shared';

// Against the shared build, which the API runs: the time zone check must
// survive bundling
describe('account update', () => {
  it('accepts a known time zone', () => {
    expect(
      updateAccountDtoSchema.safeParse({ timeZone: 'Europe/Paris' }).success,
    ).toBe(true);
  });

  it('refuses an unknown time zone', () => {
    expect(
      updateAccountDtoSchema.safeParse({ timeZone: 'Mars/Olympus_Mons' })
        .success,
    ).toBe(false);
    expect(updateAccountDtoSchema.safeParse({ timeZone: '' }).success).toBe(
      false,
    );
  });

  it('accepts only the known unit systems', () => {
    expect(
      updateAccountDtoSchema.safeParse({ unitSystem: 'IMPERIAL' }).success,
    ).toBe(true);
    expect(
      updateAccountDtoSchema.safeParse({ unitSystem: 'NAUTICAL' }).success,
    ).toBe(false);
  });

  it('stores calendar display settings as a full, valid preference', () => {
    const parsed = updateAccountDtoSchema.parse({
      calendarDisplay: {
        density: 'compact',
        card: { distance: false, objectives: false },
      },
    });
    expect(parsed.calendarDisplay).toEqual({
      density: 'compact',
      card: {
        profile: true,
        objectives: false,
        duration: true,
        distance: false,
        elevation: false,
        load: false,
      },
      summary: {
        duration: true,
        distance: true,
        elevation: true,
        load: true,
        form: true,
        acRatio: false,
      },
      wellness: true,
      view: 'month',
      seasonMonths: 6,
      coloredBy: null,
    });
  });
});
