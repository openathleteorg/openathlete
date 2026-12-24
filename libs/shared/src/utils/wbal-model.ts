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

/**
 * W'bal parameters (CP and W'), entered by the athlete.
 */
export interface WbalParameters {
  /** Critical power CP (W) — asymptote of the power-duration hyperbola. */
  cp: number;
  /** W' reserve (J) — anaerobic capacity above CP. */
  wPrime: number;
}
