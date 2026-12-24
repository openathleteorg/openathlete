/**
 * W'bal (W-prime balance) — calcul natif OpenAthlete.
 *
 * Le modèle W'bal suit la réserve de travail anaérobie (W') disponible pendant
 * un effort : elle se vide quand la puissance dépasse la Puissance Critique (CP)
 * et se recharge quand la puissance est sous CP.
 *
 * Modèle (différentiel, celui utilisé par Intervals.icu et AdaptiveRide —
 * validé le 2026-12-18, décision D1) :
 *   - vidange  (P >= CP) :  wbal -= (P - CP) * dt   (linéaire, exact)
 *   - recharge (P <  CP) :  wbal = W' - (W' - wbal) * exp(-(CP - P) * dt / W')
 *     (solution exponentielle exacte, indépendante de la taille du pas)
 *   - wbal borné à [0, W'], départ plein (wbal = W').
 *
 * Le terme de recharge est proportionnel à la marge restante (W' - wbal), ce qui
 * donne une recharge exponentielle de constante de temps tau = W' / (CP - P).
 * Un intervalle d'échantillonnage > 15 s est traité comme une pause : la
 * puissance de l'échantillon ne couvre que 15 s, le restant étant compté à 0 W
 * (MAX_SAMPLE_HOLD, calqué sur record.ts).
 *
 * Modèle différentiel de Skiba et al. (2015, Eur J Appl Physiol 115(4):703-713,
 * doi:10.1007/s00421-014-3050-3), préféré au modèle intégral de Skiba et al.
 * (2012) : calcul en une passe, indépendant de la taille du pas.
 */
/** Courbe W'bal (joules par échantillon). */
export type WbalStream = number[];

/**
 * Durée maximale (s) pendant laquelle la puissance d'un échantillon est appliquée.
 * Au-delà, l'intervalle est une pause ou une perte de signal : l'excédent est
 * compté à 0 W (récupération). Calqué sur MAX_SAMPLE_HOLD de record.ts.
 */
const MAX_SAMPLE_HOLD = 15;

/** Borne wbal à [0, wPrime]. */
function clampWb(wb: number, wPrime: number): number {
  return wb < 0 ? 0 : wb > wPrime ? wPrime : wb;
}

/**
 * Applique un segment de puissance `power` pendant `dt` secondes au W'bal.
 * Vidange (P >= CP) linéaire et exacte ; recharge (P < CP) exponentielle exacte
 * (indépendante de la taille du pas). Ne borne pas le résultat (voir clampWb).
 */
function applySegment(
  wb: number,
  power: number,
  dt: number,
  cp: number,
  wPrime: number,
): number {
  if (dt <= 0) return wb;
  const delta = cp - power;
  if (delta > 0) {
    return wPrime - (wPrime - wb) * Math.exp((-delta * dt) / wPrime);
  }
  return wb + delta * dt;
}

/**
 * Calcule la courbe W'bal pour un stream de puissance.
 *
 * @param watts  Échantillons de puissance (W), typiquement 1 Hz.
 * @param cp     Puissance Critique (W) — asymptote de l'hyperbole puissance-durée.
 * @param wPrime Réserve W' (J), capacité anaérobie totale au-dessus de CP.
 * @param times  Horodatages optionnels (secondes, monotones). Quand fournis, le
 *               temps écoulé entre échantillons pilote la mise à jour (échantillonnage
 *               variable) ; sinon un pas uniforme de 1 s est supposé. Un intervalle
 *               > 15 s est traité comme une pause : la puissance ne couvre que 15 s,
 *               le restant étant compté à 0 W (récupération).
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
    const rawDt = times && i > 0 ? Math.max(0, times[i] - times[i - 1]) : 1;
    // MAX_SAMPLE_HOLD : la puissance d'un échantillon couvre au plus 15 s ; un
    // intervalle plus long est une pause/perte de signal, l'excédent étant compté
    // à 0 W (récupération).
    const holdDt = Math.min(rawDt, MAX_SAMPLE_HOLD);
    wb = clampWb(applySegment(wb, p, holdDt, cp, wPrime), wPrime);
    const coastDt = rawDt - holdDt;
    if (coastDt > 0) {
      wb = clampWb(applySegment(wb, 0, coastDt, cp, wPrime), wPrime);
    }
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
