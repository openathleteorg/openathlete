import {
  METERS_PER_FOOT,
  type PreferredSurface,
  type Terrain,
} from '@openathlete/shared';

/** What a session's text says about where to run */
export interface SessionWishes {
  terrain?: Exclude<Terrain, 'any'>;
  /** Metres */
  ascent?: { min?: number; max?: number };
  trail: boolean;
  green: boolean;
  surfaces: PreferredSurface[];
  /** The words this was read from, as written */
  words: string[];
}

type Meaning =
  | Exclude<Terrain, 'any'>
  | 'trail'
  | 'green'
  | Exclude<PreferredSurface, 'cobble'>;

/**
 * Whole words without accents, in the nine languages of the app at once: a
 * coach does not always write in the language they read it in. Only words
 * that mean the same in all of them: Polish "las" (forest) is also a Spanish
 * article, Italian "piano" (flat) mostly says slowly.
 */
const WORDS: [Meaning, RegExp][] = [
  [
    'flat',
    /^(flach(e[mnrs]?)?|eben(e[mnrs]?)? (strecke|runde|gelande)|flat(?! out)|plats?|plate|llan[oa]s?|plan[oa]s?|pianeggiante|piatt[oa]|vlakk?e?|plaski(e|ej|m)?|plasko)(?= |$)/,
  ],
  [
    'rolling',
    /^(wellig(e[mnrs]?)?|profiliert(e[mnrs]?)?|rolling (hills?|terrain|course|route)|undulating|vallonnee?s?|ondulad[oa]s?|ondulat[oa]|glooiende?|pofaldowan\p{L}*)(?= |$)/u,
  ],
  [
    'hilly',
    /^(hugel(n|ig|ige[mnrs]?|laufe?|sprints?)?|huegel(n|ig)?|berg(e|en|ig|ige[mnrs]?|auf|lauf|laufe|anlaufe?|sprints?)?|hills?|hilly|mountains|mountainous|cotes|montagnes?|collin(a|e|are)|salit[ae]|montagna|cuestas?|montan(a|as|oso|osa)|subidas?|ladeiras?|morros?|montanhas?|heuvel(s|achtige?)?|pagork\p{L}*|gorzyst\p{L}*|podbieg\p{L}*)(?= |$)/u,
  ],
  [
    'trail',
    /^((single)?trails?|(wald)?pfade?n?|sentiers?|senderos?|sentier[oi]|trilhas?|bospad(en)?|sciezk\p{L}*|szlak\p{L}*)(?= |$)/u,
  ],
  [
    'green',
    /^(\p{L}*wald(e|es|er|ern|wege?n?|runde|lauf)?|\p{L}*park|forests?|woods|forets?|parcs?|bosques?|parques?|bosc(o|hi)|parco|florestas?|bos|bossen|lesie|lasem|lesn\p{L}*|parku)(?= |$)/u,
  ],
  ['paved', /^(asphalte?|asphaltiert\p{L}*|asfalto?|asfalcie|bitume)(?= |$)/u],
  [
    'gravel',
    /^(schotter\p{L}*|gravel|graviers?|grava|ghiaia|cascalho|grind(pad|paden|weg|wegen)?|szut(er|rze|rowa|rowe))(?= |$)/u,
  ],
  [
    'nature',
    /^(waldboden|naturboden|feldwege?n?|weich(er|em|en) (boden|untergrund)|soft (ground|surface)|dirt)(?= |$)/,
  ],
];

/** Japanese has no spaces between words */
const JAPANESE: [Meaning, RegExp][] = [
  ['flat', /平坦|フラット/],
  ['rolling', /起伏/],
  ['hilly', /坂道|上り坂|坂ダッシュ|峠/],
  ['trail', /トレイル|山道/],
  ['green', /森|公園/],
  ['paved', /舗装路|アスファルト/],
  ['gravel', /砂利/],
];

/**
 * "Not hilly" is no wish for hills. Portuguese "no" (in the) is caught with
 * the Spanish and English one: a wish missed is better than one turned over.
 */
const NEGATION =
  /^(kein\p{L}*|nicht|ohne|statt|weder|no|not|without|avoid|never|instead|pas|sans|non|eviter|evitez|evite|sin|nao|sem|evitar|evita|senza|evitare|geen|niet|zonder|nie|bez|unikaj|unikac|vermeide|meide)$/u;
const NEGATION_AFTER = /^(ver)?meiden$/;
const NEGATION_JAPANESE = /なし|ない|避け|未舗装/;
/** Words between a negation and what it is about: "not on the hills" */
const NEGATION_REACH = 3;

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/ł/g, 'l');

const NUMBER = String.raw`(?:(\d{2,5})\s*(?:-|–|bis|to|a)\s*)?(\d{2,5})`;
const METRES = String.raw`(m|ft|feet|metres?|meters?|metros|metri|metrow)`;
const CLIMB = String.raw`(?:denivele|desnivel|dislivello|przewyzszen\p{L}*)`;
const ASCENTS = [
  // "200 hm", "300 m D+", "1000 ft of climbing"
  new RegExp(
    String.raw`${NUMBER}\s*()(?:hm|hohenmetern?|hoogtemeters?)(?![\p{L}/])(?!\s*/)`,
    'gu',
  ),
  new RegExp(
    String.raw`${NUMBER}\s*${METRES}\s*(?:d\+|(?:of )?(?:climb(?:ing)?|elevation|ascent|vert(?:ical)?)(?!\p{L})|(?:de |di )?${CLIMB})`,
    'gu',
  ),
  // "Höhenmeter: 200"
  new RegExp(
    String.raw`hohenmeter[\s:=]+${NUMBER}(?!\d|\s*(?:k?m|min|h)(?!\p{L}))`,
    'gu',
  ),
  // "D+ 300 m", "desnivel: 300 m"
  new RegExp(
    String.raw`(?:d\+|${CLIMB}|elevation gain|獲得標高|累積標高)(?:\s|:|=|de|di|positivo|positif)*${NUMBER}\s*${METRES}(?!\p{L})`,
    'gu',
  ),
];
const AT_MOST =
  /(max\.?|maximal|hochstens|at most|up to|unter|under|bis zu)\s*$/;
const AT_LEAST = /(min\.?|mindestens|at least|uber|over)\s*$/;
/** Around a single figure: no loop meets it to the metre */
const ASCENT_TOLERANCE = 0.2;
const ASCENT_LEEWAY = 20;

/** The elevation gains, in metres, that count as the one planned */
export const ascentAround = (metres: number) => {
  const leeway = Math.max(metres * ASCENT_TOLERANCE, ASCENT_LEEWAY);
  return { min: Math.max(0, metres - leeway), max: metres + leeway };
};

/** The largest gain the text names: the total, when it also names parts */
function readAscent(text: string): SessionWishes['ascent'] {
  const flat = fold(text).replace(
    /(\d)[.,'\u202f\u00a0](?=\d{3}(?!\d))/g,
    '$1',
  );
  let found: { value: number; ascent: SessionWishes['ascent'] } | undefined;
  for (const pattern of ASCENTS) {
    for (const match of flat.matchAll(pattern)) {
      const before = flat.slice(0, match.index);
      // "10 x 50 hm" is not a total, "1.5 m" not five metres
      if (/([x×*]\s*|[\d.,])$/.test(before)) continue;
      const unit = /^f/.test(match[3] ?? '') ? METERS_PER_FOOT : 1;
      const value = Number(match[2]) * unit;
      if (value <= 0 || value > 10_000) continue;
      if (found && found.value >= value) continue;
      const from = match[1] ? Number(match[1]) * unit : undefined;
      found = {
        value,
        ascent:
          from !== undefined && from <= value
            ? { min: from, max: value }
            : AT_MOST.test(before)
              ? { max: value }
              : AT_LEAST.test(before)
                ? { min: value }
                : ascentAround(value),
      };
    }
  }
  return found?.ascent;
}

/** What the text says about where to run: a proposal, no more */
export function readSessionWishes(texts: string[]): SessionWishes {
  const found = new Map<Meaning, string>();
  const add = (meaning: Meaning, word: string) => {
    if (!found.has(meaning)) found.set(meaning, word);
  };

  for (const clause of texts.flatMap((text) =>
    text.split(/[.,;:!?()\n。、]/),
  )) {
    const words = clause.match(/\p{L}+/gu) ?? [];
    const folded = words.map(fold);
    folded.forEach((_, i) => {
      const rest = folded.slice(i).join(' ');
      for (const [meaning, pattern] of WORDS) {
        const count = pattern.exec(rest)?.[0].split(' ').length;
        if (!count) continue;
        const negated =
          folded
            .slice(Math.max(0, i - NEGATION_REACH), i)
            .some((word) => NEGATION.test(word)) ||
          folded
            .slice(i + count, i + count + 2)
            .some((word) => NEGATION_AFTER.test(word));
        if (!negated) add(meaning, words.slice(i, i + count).join(' '));
      }
    });
    if (NEGATION_JAPANESE.test(clause)) continue;
    for (const [meaning, pattern] of JAPANESE) {
      const word = pattern.exec(clause)?.[0];
      if (word) add(meaning, word);
    }
  }

  // Flat to warm up, then the hills: the text wants no one terrain.
  // "Rolling hills" are rolling.
  if (found.has('flat') && (found.has('rolling') || found.has('hilly')))
    for (const terrain of ['flat', 'rolling', 'hilly'] as const)
      found.delete(terrain);
  if (found.has('rolling')) found.delete('hilly');

  return {
    terrain: (['flat', 'rolling', 'hilly'] as const).find((terrain) =>
      found.has(terrain),
    ),
    ascent: readAscent(texts.join('\n')),
    trail: found.has('trail'),
    green: found.has('green'),
    surfaces: (['paved', 'gravel', 'nature'] as const).filter((surface) =>
      found.has(surface),
    ),
    words: [...new Set(found.values())],
  };
}
