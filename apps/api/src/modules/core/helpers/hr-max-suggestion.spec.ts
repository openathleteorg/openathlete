import { suggestHrMax } from './hr-max-suggestion';

describe('suggestHrMax', () => {
  it('takes the highest minute another session confirms', () => {
    expect(suggestHrMax([150, 162, 171, 186, 187, 160])).toBe(187);
  });

  it('leaves a lone peak out: a strap that slipped', () => {
    expect(suggestHrMax([150, 162, 171, 185, 186, 213])).toBe(186);
  });

  it('leaves out what no heart does', () => {
    expect(suggestHrMax([228, 227, 184, 183, 170, 160])).toBe(184);
  });

  it('says nothing from a few sessions', () => {
    expect(suggestHrMax([186, 187, 185, 180])).toBeNull();
    expect(suggestHrMax([])).toBeNull();
  });

  it('says nothing of someone who only went easy', () => {
    expect(suggestHrMax([146, 147, 138, 145, 140, 139])).toBeNull();
  });

  it('says nothing when no two sessions agree', () => {
    expect(suggestHrMax([200, 190, 180, 170, 160])).toBeNull();
  });
});
