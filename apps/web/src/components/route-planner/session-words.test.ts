import { describe, expect, it } from 'vitest';

import { readSessionWishes } from './session-words';

const read = (text: string) => readSessionWishes([text]);

describe('readSessionWishes', () => {
  it.each([
    ['Lockerer Lauf, möglichst flach', 'flat', 'flach'],
    ['hügelige Runde', 'hilly', 'hügelige'],
    ['Easy run on rolling hills', 'rolling', 'rolling hills'],
    ['Sortie vallonnée', 'rolling', 'vallonnée'],
    ['Rodaje llano', 'flat', 'llano'],
    ['Corsa collinare', 'hilly', 'collinare'],
    ['Rustige duurloop, vlak', 'flat', 'vlak'],
    ['Bieg po płaskim', 'flat', 'płaskim'],
    ['Treino com subidas', 'hilly', 'subidas'],
    ['平坦なコースでジョグ', 'flat', '平坦'],
  ])('reads the terrain of "%s"', (text, terrain, word) => {
    expect(read(text)).toMatchObject({ terrain, words: [word] });
  });

  it('reads paths and surfaces', () => {
    expect(read('Trail im Tharandter Wald, gern Schotter')).toMatchObject({
      trail: true,
      green: true,
      surfaces: ['gravel'],
      words: ['Trail', 'Wald', 'Schotter'],
    });
  });

  it.each([
    'nicht hügelig',
    'heute keine Berge',
    'Berge meiden',
    'avoid the hills',
    'sans côtes',
    '坂道なし',
    // Neither a slope, nor a place, nor flat ground
    'Lauf in Freiberg über die Bergstraße',
    '4 x 200 m flat out',
    "à côté de l'école",
    // Both: no one terrain fits
    'Flach einlaufen, dann hügelig',
  ])('wants no terrain in "%s"', (text) => {
    expect(read(text)).toMatchObject({ terrain: undefined, words: [] });
  });

  it.each([
    ['ca. 200 hm', { min: 160, max: 240 }],
    ['1.200 Höhenmeter', { min: 960, max: 1440 }],
    ['Höhenmeter: 300', { min: 240, max: 360 }],
    ['200-300 hm', { min: 200, max: 300 }],
    ['maximal 150 hm', { max: 150 }],
    ['mindestens 400 hm', { min: 400 }],
    ['Sortie longue 500 m D+', { min: 400, max: 600 }],
    ['desnivel 50 m', { min: 30, max: 70 }],
    ['insgesamt 600 hm, davon 200 hm am Ende', { min: 480, max: 720 }],
  ])('reads the climbing of "%s"', (text, ascent) => {
    expect(read(text).ascent).toEqual(ascent);
  });

  it('reads feet', () => {
    expect(read('1000 ft of climbing').ascent?.min).toBeCloseTo(243.84);
  });

  it.each([
    '10 x 50 hm',
    '600 hm/h',
    '10 km in 50 min',
    'camp at 1500 m',
    '5 x 1000 m',
    'Höhenmeter 10 km',
  ])('takes no climbing from "%s"', (text) => {
    expect(read(text).ascent).toBeUndefined();
  });
});
