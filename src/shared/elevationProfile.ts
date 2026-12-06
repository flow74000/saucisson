import {
  buildRoadSplineNodesMeters,
  evalCubic1D,
  type RawZwiftRoad,
} from './zwiftWorlds';

/**
 * Profil altimétrique rééchantillonné à pas constant.
 * `alt[i]` correspond à la distance `i * stepM` (0..lengthM inclus, soit `alt.length = n + 1`).
 * Pour un profil bouclé, `alt[n] ≈ alt[0]`.
 */
export interface ElevationProfile {
  key: string;
  looped: boolean;
  lengthM: number;
  stepM: number;
  alt: number[];
  /** Coordonnées monde (m) de chaque échantillon — vides pour un profil synthétique */
  x: number[];
  y: number[];
  minAlt: number;
  maxAlt: number;
}

export interface ProfileSample {
  altitude: number;
  grade: number;
}

const TARGET_STEP_M = 8;
const MAX_SAMPLES = 6000;

function smoothAltitudes(alt: number[], radius: number, looped: boolean): number[] {
  if (radius < 1 || alt.length < 3) return alt.slice();
  const n = alt.length;
  // Pour une boucle, le dernier point duplique le premier : on lisse sur n-1 points circulaires
  const count = looped ? n - 1 : n;
  const out = new Array<number>(n);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k++) {
      let j = i + k;
      if (looped) {
        j = ((j % count) + count) % count;
      } else if (j < 0 || j >= count) {
        continue;
      }
      // Noyau triangulaire : transitions de pente douces
      const w = radius + 1 - Math.abs(k);
      sum += alt[j] * w;
      weight += w;
    }
    out[i] = sum / weight;
  }
  if (looped) out[n - 1] = out[0];
  return out;
}

function finalizeProfile(
  key: string,
  looped: boolean,
  lengthM: number,
  alt: number[],
  x: number[],
  y: number[]
): ElevationProfile {
  let minAlt = Number.POSITIVE_INFINITY;
  let maxAlt = Number.NEGATIVE_INFINITY;
  for (const a of alt) {
    if (a < minAlt) minAlt = a;
    if (a > maxAlt) maxAlt = a;
  }
  return {
    key,
    looped,
    lengthM,
    stepM: lengthM / Math.max(1, alt.length - 1),
    alt,
    x,
    y,
    minAlt,
    maxAlt,
  };
}

/**
 * Construit le profil altimétrique d'une route Zwift à partir de sa spline 3D (roads.json),
 * orienté dans le sens de circulation du joueur (`reverse`).
 */
export function buildRoadElevationProfile(
  road: RawZwiftRoad,
  reverse: boolean,
  key: string
): ElevationProfile | null {
  const nodes = buildRoadSplineNodesMeters(road);
  if (nodes.length < 2) return null;

  // 1. Polyligne dense le long de la spline (x, y, z en mètres)
  const dense: Array<{ x: number; y: number; z: number; cum: number }> = [
    { x: nodes[0].end[0], y: nodes[0].end[1], z: nodes[0].end[2], cum: 0 },
  ];
  let running = 0;
  const pushPoint = (px: number, py: number, pz: number): void => {
    const last = dense[dense.length - 1];
    const step = Math.hypot(px - last.x, py - last.y);
    if (step > 0.05) {
      running += step;
      dense.push({ x: px, y: py, z: pz, cum: running });
    }
  };

  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1].end;
    const curr = nodes[i];
    if (curr.cp1 && curr.cp2) {
      const subSteps = 12;
      for (let s = 1; s <= subSteps; s++) {
        const t = s / subSteps;
        pushPoint(
          evalCubic1D(t, prev[0], curr.cp1[0], curr.cp2[0], curr.end[0]),
          evalCubic1D(t, prev[1], curr.cp1[1], curr.cp2[1], curr.end[1]),
          evalCubic1D(t, prev[2], curr.cp1[2], curr.cp2[2], curr.end[2])
        );
      }
    } else {
      pushPoint(curr.end[0], curr.end[1], curr.end[2]);
    }
  }

  const lengthM = running;
  if (lengthM < 30 || dense.length < 2) return null;

  // 2. Rééchantillonnage à pas constant
  const n = Math.min(MAX_SAMPLES, Math.max(4, Math.ceil(lengthM / TARGET_STEP_M)));
  const step = lengthM / n;
  const xs = new Array<number>(n + 1);
  const ys = new Array<number>(n + 1);
  const zs = new Array<number>(n + 1);
  let seg = 0;
  for (let i = 0; i <= n; i++) {
    const d = Math.min(lengthM, i * step);
    while (seg < dense.length - 2 && dense[seg + 1].cum < d) seg++;
    const a = dense[seg];
    const b = dense[Math.min(dense.length - 1, seg + 1)];
    const span = Math.max(1e-6, b.cum - a.cum);
    const r = Math.min(1, Math.max(0, (d - a.cum) / span));
    xs[i] = a.x + (b.x - a.x) * r;
    ys[i] = a.y + (b.y - a.y) * r;
    zs[i] = a.z + (b.z - a.z) * r;
  }

  const looped = Boolean(road.looped);
  if (looped) zs[n] = zs[0];

  if (reverse) {
    xs.reverse();
    ys.reverse();
    zs.reverse();
  }

  const smoothRadius = Math.max(1, Math.round(16 / step));
  return finalizeProfile(key, looped, lengthM, smoothAltitudes(zs, smoothRadius, looped), xs, ys);
}

/**
 * Profil synthétique bouclé du Simulateur : plat, bosse à 6 %, descente, mur à 11 %, raide 8 %, longue descente.
 * Les longueurs sont exprimées sur une base de 10 km puis mises à l'échelle (les pentes sont conservées).
 */
export const MOCK_PROFILE_KEY = 'mock:scripted';

export function buildMockScriptedProfile(lengthM: number): ElevationProfile {
  const baseSegments: Array<[number, number]> = [
    [1400, 0.5], // Plat de départ
    [250, 2.5], // Faux-plat d'approche
    [1100, 6.0], // Bosse à 6 %
    [400, 3.0], // Replat sommital
    [300, 0.5],
    [900, -4.0], // Descente
    [800, 1.0], // Plat roulant
    [250, 4.5], // Pied du mur
    [550, 11.0], // Mur à 11 %
    [300, 8.5], // Raide
    [350, 3.0], // Sortie de mur
  ];
  const baseTotal = 10_000;
  const used = baseSegments.reduce((acc, [len]) => acc + len, 0);
  const rise = baseSegments.reduce((acc, [len, g]) => acc + (len * g) / 100, 0);
  const descentLen = 2200;
  const flatLen = Math.max(0, baseTotal - used - descentLen);
  const segments: Array<[number, number]> = [
    ...baseSegments,
    [descentLen, (-rise / descentLen) * 100], // Longue descente qui referme la boucle
    [flatLen, 0],
  ];

  const length = Math.max(500, lengthM);
  const scale = length / baseTotal;
  const n = Math.min(MAX_SAMPLES, Math.ceil(length / 5));
  const step = length / n;
  const alt = new Array<number>(n + 1);

  let segIdx = 0;
  let segStart = 0;
  let current = 20;
  alt[0] = current;
  for (let i = 1; i <= n; i++) {
    const dMid = (i - 0.5) * step;
    while (
      segIdx < segments.length - 1 &&
      dMid > segStart + segments[segIdx][0] * scale
    ) {
      segStart += segments[segIdx][0] * scale;
      segIdx++;
    }
    current += (step * segments[segIdx][1]) / 100;
    alt[i] = current;
  }
  // Correction de fermeture numérique de la boucle
  const drift = alt[n] - alt[0];
  for (let i = 1; i <= n; i++) alt[i] -= (drift * i) / n;

  const smoothRadius = Math.max(1, Math.round(45 / step));
  return finalizeProfile(MOCK_PROFILE_KEY, true, length, smoothAltitudes(alt, smoothRadius, true), [], []);
}

/** Normalise une distance sur le profil (modulo pour une boucle, borné sinon) */
export function wrapProfileDistance(profile: ElevationProfile, d: number): number {
  if (profile.looped) {
    return ((d % profile.lengthM) + profile.lengthM) % profile.lengthM;
  }
  return Math.min(profile.lengthM, Math.max(0, d));
}

export function altitudeAt(profile: ElevationProfile, d: number): number {
  const dd = wrapProfileDistance(profile, d);
  const n = profile.alt.length - 1;
  const f = dd / profile.stepM;
  const i = Math.min(n - 1, Math.max(0, Math.floor(f)));
  const r = Math.min(1, Math.max(0, f - i));
  return profile.alt[i] + (profile.alt[i + 1] - profile.alt[i]) * r;
}

/** Pente (%) centrée, calculée sur ±halfWindowM mètres */
export function gradeAt(profile: ElevationProfile, d: number, halfWindowM = 10): number {
  let d0 = d - halfWindowM;
  let d1 = d + halfWindowM;
  if (!profile.looped) {
    d0 = Math.max(0, d0);
    d1 = Math.min(profile.lengthM, d1);
  }
  const span = d1 - d0;
  if (span <= 0.01) return 0;
  return ((altitudeAt(profile, d1) - altitudeAt(profile, d0)) / span) * 100;
}

export function sampleProfile(profile: ElevationProfile, d: number): ProfileSample {
  return { altitude: altitudeAt(profile, d), grade: gradeAt(profile, d) };
}

/**
 * Projette une position monde (x, y, altitude) sur le profil d'une route et renvoie la distance curviligne.
 * Recherche d'abord dans une fenêtre autour de `hintDistanceM`, puis repli sur un balayage complet.
 */
export function projectOntoProfile(
  profile: ElevationProfile,
  x: number,
  y: number,
  altitude: number,
  hintDistanceM: number | null
): { distanceM: number; errorM: number } | null {
  const n = profile.x.length - 1;
  if (n < 1) return null;

  const scan = (fromIdx: number, toIdx: number): { distanceM: number; errorM: number } => {
    let bestErr = Number.POSITIVE_INFINITY;
    let bestDist = 0;
    for (let k = fromIdx; k < toIdx; k++) {
      const i = profile.looped ? ((k % n) + n) % n : Math.min(n - 1, Math.max(0, k));
      const ax = profile.x[i];
      const ay = profile.y[i];
      const bx = profile.x[i + 1];
      const by = profile.y[i + 1];
      const vx = bx - ax;
      const vy = by - ay;
      const len2 = vx * vx + vy * vy;
      const t = len2 > 1e-9 ? Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / len2)) : 0;
      const px = ax + vx * t;
      const py = ay + vy * t;
      const pz = profile.alt[i] + (profile.alt[i + 1] - profile.alt[i]) * t;
      // Pondération de l'altitude : départage les ponts / croisements à niveaux différents
      const dz = (altitude - pz) * 0.6;
      const err = Math.sqrt((x - px) * (x - px) + (y - py) * (y - py) + dz * dz);
      if (err < bestErr) {
        bestErr = err;
        bestDist = (i + t) * profile.stepM;
      }
    }
    return { distanceM: bestDist, errorM: bestErr };
  };

  if (hintDistanceM !== null && Number.isFinite(hintDistanceM)) {
    const hintIdx = Math.round(wrapProfileDistance(profile, hintDistanceM) / profile.stepM);
    const windowIdx = Math.ceil(400 / profile.stepM);
    const local = scan(hintIdx - windowIdx, hintIdx + windowIdx);
    if (local.errorM < 30) return local;
  }
  return scan(0, n);
}

/** Palette Swiss Telemetry par tranche de pente */
export function getGradeColor(grade: number): string {
  if (grade >= 11) return '#F43F5E';
  if (grade >= 8) return '#FB923C';
  if (grade >= 5) return '#FBBF24';
  if (grade >= 2) return '#38BDF8';
  return '#94A3B8';
}
