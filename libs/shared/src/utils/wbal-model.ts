/**
 * W'bal (W-prime balance) — calcul natif OpenAthlete.
 *
 * Le modèle W'bal suit la réserve de travail anaérobie (W') disponible pendant
 * un effort : elle se vide quand la puissance dépasse la Puissance Critique (CP)
 * et se recharge quand la puissance est sous CP.
 *
 * Modèle (différentiel, celui utilisé par Intervals.icu et AdaptiveRide —
 * validé le 2026-12-18, décision D1) :
 *   - vidange  (P >= CP) :  wbal -= (P - CP) * dt
 *   - recharge (P <  CP) :  wbal += (CP - P) * (W' - wbal) / W' * dt
 *   - wbal borné à [0, W'], départ plein (wbal = W').
 *
 * Le terme de recharge est proportionnel à la marge restante (W' - wbal), ce qui
 * donne une recharge exponentielle de constante de temps tau = W' / (CP - P).
 * Ce modèle différentiel est préféré au modèle intégral de Skiba (2012)
 * (Welburn, PhD — littérature W'bal).
 */
import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';
import { SPORT_TYPE } from '../types/misc/core/sport-type.enum';
import { criticalFit } from './critical-model';

/** Courbe W'bal (joules par échantillon). */
export type WbalStream = number[];

/**
 * Calcule la courbe W'bal pour un stream de puissance.
 *
 * @param watts  Échantillons de puissance (W), typiquement 1 Hz.
 * @param cp     Puissance Critique (W) — asymptote de l'hyperbole puissance-durée.
 * @param wPrime Réserve W' (J), capacité anaérobie totale au-dessus de CP.
 * @param times  Horodatages optionnels (secondes, monotones). Quand fournis, le
 *               temps écoulé entre échantillons pilote la mise à jour (échantillonnage
 *               variable) ; sinon un pas uniforme de 1 s est supposé.
 * @returns      W'bal (J) par échantillon, borné à [0, wPrime].
 * @throws TypeError si CP ou W' est invalide (non fini, ou W' <= 0).
 */
export function wbalStream(
  watts: readonly number[],
  cp: number,
  wPrime: number,
  times?: readonly number[],
): WbalStream {
  if (!Number.isFinite(cp)) {
    throw new TypeError('wbalStream: CP doit être un nombre fini');
  }
  if (!Number.isFinite(wPrime) || wPrime <= 0) {
    throw new TypeError("wbalStream: W' doit être un nombre fini positif");
  }

  const n = watts.length;
  const out: WbalStream = new Array<number>(n);
  let wb = wPrime; // réserve pleine au départ

  for (let i = 0; i < n; i++) {
    const p = watts[i];
    const dt = times && i > 0 ? Math.max(0, times[i] - times[i - 1]) : 1;
    const delta = cp - p; // > 0 => recharge, <= 0 => vidange
    if (delta > 0) {
      wb += delta * ((wPrime - wb) / wPrime) * dt;
    } else {
      wb += delta * dt;
    }
    wb = wb < 0 ? 0 : wb > wPrime ? wPrime : wb;
    out[i] = wb;
  }

  return out;
}

/**
 * Temps avant épuisement (secondes) si la puissance actuelle est tenue.
 * Renvoie Infinity si P <= CP (pas d'épuisement), sinon wbal / (P - CP).
 * C'est l'indicateur « temps avant épuisement » affiché par AdaptiveRide.
 */
export function wbalTimeToEmpty(
  wbal: number,
  power: number,
  cp: number,
): number {
  const surplus = power - cp;
  if (surplus <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(0, wbal) / surplus;
}

/** Paramètres estimés pour le W'bal : puissance critique, réserve W' et confiance. */
export interface WbalParameters {
  /** Puissance critique CP (W) — asymptote de l'hyperbole puissance-durée. */
  cp: number;
  /** Réserve W' (J) — capacité anaérobie au-dessus de CP. */
  wPrime: number;
  /** Marge de confiance 95 % sur CP (W) : plus large = efforts moins nombreux/concordants. */
  margin: number;
  /** Nombre d'efforts soutenus utilisés pour le fit. */
  efforts: number;
}

/**
 * Fenêtre soutenue pour l'estimation de W' : 5–20 min.
 *
 * Sous 5 min, les efforts sont pollués par le Pmax (anaérobie) → W' sous-estimée.
 * Au-delà de 20 min, la régression travail-temps sur-pondère les longues durées
 * → W' faussée. Validé le 2026-12-18 : cette fenêtre → W' ≈ 22,5 kJ, cohérent avec
 * le mb_wbal prouvé (20,9 kJ) et le MORTON_3P ICU (22,2 kJ), vs 16 kJ pour un fit 2–20 min.
 */
const SUSTAINED_MIN_SECONDS = 300;
const SUSTAINED_MAX_SECONDS = 1200;

/**
 * Estime CP et W' pour le W'bal depuis les meilleurs efforts sur la fenêtre
 * soutenue (5–20 min).
 *
 * L'appelant doit passer les records **combinés** outdoor + indoor/virtuel
 * (CYCLING + VIRTUAL_RIDE, meilleur par durée) — une seule source sous-estimerait
 * les bests soutenus (l'outdoor seul casse le CP). La marge 95 % indique la
 * confiance dans l'estimation.
 *
 * Renvoie `null` s'il y a moins de 3 efforts dans la fenêtre (pas de quoi faire
 * un fit fiable) — auquel cas, retomber sur l'override manuel.
 */
export function estimateWbalParameters(
  records: BestRecordDto[],
  sport: SPORT_TYPE,
): WbalParameters | null {
  const sustained = records.filter(
    (r) =>
      r.type === RECORD_TYPE.POWER &&
      r.duration !== null &&
      r.duration >= SUSTAINED_MIN_SECONDS &&
      r.duration <= SUSTAINED_MAX_SECONDS,
  );
  const fit = criticalFit(sustained, sport);
  if (fit === null || fit.kind !== 'power') return null;
  return {
    cp: fit.critical,
    wPrime: fit.reserve,
    margin: fit.margin,
    efforts: fit.efforts.length,
  };
}
