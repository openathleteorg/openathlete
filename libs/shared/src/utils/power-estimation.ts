import type { BestRecordDto } from '../types/dtos/core/records.dto';
import { RECORD_TYPE } from '../types/misc/core/record-type.enum';
import { T_95 } from './critical-model';
import { estimatePmax } from './pmax-model';

/**
 * Borne basse (secondes) de la fenêtre de fit CP/W' : 5 min. En dessous, la
 * contribution de W'/t devient trop faible et les efforts courts (sprint)
 * tirent W' vers le bas — modèle hyperbolique non valide là.
 */
const MIN_FIT_DURATION_SECONDS = 300;

/**
 * Borne haute (secondes) de la fenêtre de fit CP/W' : 30 min. Au-delà, les
 * bests « endurance » longs (1 h, 2 h) ne sont pas maxiaux et biaisent CP.
 *
 * Fenêtre 5–30 min validée empiriquement (calibration décembre 2026) : elle
 * colle à la fois au best 20 min et à la consommation réelle de W' en course.
 * Fitter sur le 20 min seul sous-estime W' ; la fenêtre 5–30 min l'ane sur la
 * bonne région.
 */
const MAX_FIT_DURATION_SECONDS = 1800;

/** Nombre minimal de bests dans la fenêtre pour tenter le fit (2 paramètres). */
const MIN_FIT_EFFORTS = 3;

/**
 * Estimation CP / W' / Pmax (les « 3P ») à partir des bests de puissance,
 * au format Monod–Scherrer 2 paramètres : P(t) = CP + W'/t.
 *
 * - **CP / W'** : fit aux moindres carrés exact (équation normale 2×2, sans
 *   dépendance) sur les bests POWER de la fenêtre 5–30 min, dédoublonnés par
 *   durée (meilleure valeur conservée). Intervalles de confiance 95 % par la
 *   loi de Student (ddl = n−2), même table que `criticalFit`.
 * - **Pmax** : délégué à `estimatePmax` (meilleure puissance ≤ 60 s) — PAS un
 *   fit 3P conjoint, afin de ne pas faire bouger CP/W' (voir `pmax-model`).
 *
 * L'appelant DOIT passer les records **combinés** outdoor + indoor/virtuel
 * (CYCLING + VIRTUAL_RIDE), best par durée (voir `WbalService`).
 *
 * @returns CP (W), W' (J), Pmax (W, `null` si aucun best ≤ 60 s), les
 *          demi-largeurs d'IC 95 % et les efforts utilisés — ou `null` si
 *          moins de 3 bests dans la fenêtre 5–30 min, ou fit non positif.
 */
export interface PowerEstimation {
  /** Puissance critique (CP), en watts */
  critical: number;
  /** Réserve anaérobie W', en joules */
  reserve: number;
  /** Puissance maximale estimée (Pmax), en watts — `null` si aucun best ≤ 60 s */
  pmax: number | null;
  /** Demi-largeur de l'IC 95 % sur CP, en watts */
  criticalMargin: number;
  /** Demi-largeur de l'IC 95 % sur W', en joules */
  reserveMargin: number;
  /** Bests POWER retenus pour le fit (fenêtre 5–30 min), en secondes et watts */
  efforts: { seconds: number; watts: number }[];
}

/**
 * Estime CP / W' / Pmax depuis des bests de puissance (voir `PowerEstimation`).
 * Fenêtre de fit 5–30 min ; `null` si moins de 3 bests dans la fenêtre.
 */
export function powerEstimation(
  records: BestRecordDto[],
): PowerEstimation | null {
  // Bests POWER dans la fenêtre, dédoublonnés par durée (meilleure valeur).
  const byDuration = new Map<number, number>();
  for (const r of records) {
    if (r.type !== RECORD_TYPE.POWER) continue;
    if (r.duration == null) continue;
    if (!(r.value > 0)) continue;
    if (
      r.duration < MIN_FIT_DURATION_SECONDS ||
      r.duration > MAX_FIT_DURATION_SECONDS
    ) {
      continue;
    }
    const prev = byDuration.get(r.duration);
    if (prev === undefined || r.value > prev)
      byDuration.set(r.duration, r.value);
  }
  const efforts = [...byDuration.entries()]
    .map(([seconds, watts]) => ({ seconds, watts }))
    .sort((a, b) => a.seconds - b.seconds);
  if (efforts.length < MIN_FIT_EFFORTS) return null;

  // Fit 2P exact par équations normales : P = CP + W'·(1/t), x = 1/t.
  const n = efforts.length;
  let sx = 0;
  let sxx = 0;
  let sy = 0;
  let sxy = 0;
  for (const e of efforts) {
    const x = 1 / e.seconds;
    sx += x;
    sxx += x * x;
    sy += e.watts;
    sxy += x * e.watts;
  }
  const det = n * sxx - sx * sx;
  if (!(det > 0)) return null;
  const reserve = (n * sxy - sx * sy) / det; // W' (pente)
  const critical = (sy - reserve * sx) / n; // CP (ordonnée à l'origine)
  if (!(critical > 0) || !(reserve > 0)) return null;

  // IC 95 % (Student, ddl = n−2) : Var(CP) = s²·Σx²/det, Var(W') = s²·n/det.
  let ssr = 0;
  for (const e of efforts) {
    const predicted = critical + reserve / e.seconds;
    ssr += (e.watts - predicted) ** 2;
  }
  const s2 = ssr / (n - 2);
  const t = T_95[Math.min(n - 3, T_95.length - 1)];
  const criticalMargin = t * Math.sqrt((s2 * sxx) / det);
  const reserveMargin = t * Math.sqrt((s2 * n) / det);

  // Pmax : meilleure puissance courte (≤ 60 s), pas de fit conjoint.
  const pmax = estimatePmax(records);

  return {
    critical,
    reserve,
    pmax,
    criticalMargin,
    reserveMargin,
    efforts,
  };
}
