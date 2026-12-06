import { useEffect, useRef, type MutableRefObject } from 'react';
import type { TelemetryData } from '../../shared/types';
import {
  MOCK_PROFILE_KEY,
  buildMockScriptedProfile,
  buildRoadElevationProfile,
  projectOntoProfile,
  wrapProfileDistance,
  type ElevationProfile,
} from '../../shared/elevationProfile';
import { getWorldRawRoads } from '../utils/zwiftWorlds';

export interface ElevationRiderMarker {
  id: string;
  /** Décalage curviligne par rapport au joueur (m) : positif = devant */
  offsetM: number;
  wkg: number;
}

export interface ElevationTrackState {
  profile: ElevationProfile | null;
  /** Dernière distance curviligne connue (m) */
  targetDistanceM: number | null;
  /** Distance affichée, lissée + extrapolée à 60 FPS (m) */
  displayDistanceM: number | null;
  /** performance.now() de la dernière mise à jour télémétrie */
  updatedAtMs: number;
  speedMps: number;
  /** Pente instantanée rapportée par la télémétrie (%) */
  grade: number;
  riders: ElevationRiderMarker[];
}

const profileCache = new Map<string, ElevationProfile | null>();

function resolveProfile(telemetry: TelemetryData): ElevationProfile | null {
  const ctx = telemetry.elevation;
  if (!ctx) return null;

  if (ctx.source === 'mock-scripted') {
    const length = ctx.lengthM ?? 0;
    if (length <= 0) return null;
    const key = `${MOCK_PROFILE_KEY}:${length.toFixed(1)}`;
    const cached = profileCache.get(key);
    if (cached) return cached;
    const built = buildMockScriptedProfile(length);
    profileCache.set(key, built);
    return built;
  }

  const worldId = telemetry.worldId || 1;
  const key = `road:${worldId}:${telemetry.roadId}:${ctx.reverse ? 'r' : 'f'}`;
  if (profileCache.has(key)) return profileCache.get(key) ?? null;

  const rawRoads = getWorldRawRoads(worldId);
  if (!rawRoads) return null; // Chargement de roads.json en cours : réessai au prochain tick

  const road = rawRoads.find((r) => r.id === telemetry.roadId);
  const built = road ? buildRoadElevationProfile(road, ctx.reverse, key) : null;
  profileCache.set(key, built);
  return built;
}

/** Plus courte différence signée entre deux distances, en tenant compte du bouclage */
export function profileDelta(profile: ElevationProfile, from: number, to: number): number {
  let delta = to - from;
  if (profile.looped) {
    const half = profile.lengthM / 2;
    while (delta > half) delta -= profile.lengthM;
    while (delta < -half) delta += profile.lengthM;
  }
  return delta;
}

/**
 * Avance la distance affichée : extrapolation par la vitesse depuis la dernière trame télémétrie + lissage exponentiel.
 * À appeler dans la boucle requestAnimationFrame des widgets.
 */
export function advanceElevationTrack(
  state: ElevationTrackState,
  nowMs: number,
  dtSec: number
): number | null {
  const profile = state.profile;
  if (!profile || state.targetDistanceM === null) return null;

  const sinceUpdateSec = Math.min(1.2, Math.max(0, (nowMs - state.updatedAtMs) / 1000));
  const predicted = wrapProfileDistance(
    profile,
    state.targetDistanceM + state.speedMps * sinceUpdateSec
  );

  if (state.displayDistanceM === null) {
    state.displayDistanceM = predicted;
    return predicted;
  }

  const delta = profileDelta(profile, state.displayDistanceM, predicted);
  if (Math.abs(delta) > 250) {
    state.displayDistanceM = predicted;
  } else {
    const alpha = 1 - Math.exp(-dtSec * 6);
    state.displayDistanceM = wrapProfileDistance(profile, state.displayDistanceM + delta * alpha);
  }
  return state.displayDistanceM;
}

/**
 * Suit le profil altimétrique de la route courante et la position curviligne du joueur.
 * Renvoie une ref mutable lue par les boucles Canvas (aucun re-render React à 60 FPS).
 */
export function useElevationTrack(
  telemetry: TelemetryData | null
): MutableRefObject<ElevationTrackState> {
  const stateRef = useRef<ElevationTrackState>({
    profile: null,
    targetDistanceM: null,
    displayDistanceM: null,
    updatedAtMs: 0,
    speedMps: 0,
    grade: 0,
    riders: [],
  });

  useEffect(() => {
    if (!telemetry) return;
    const s = stateRef.current;
    const profile = resolveProfile(telemetry);

    if (profile !== s.profile) {
      s.profile = profile;
      s.targetDistanceM = null;
      s.displayDistanceM = null;
    }

    s.speedMps = Math.max(0, telemetry.speed / 3.6);
    s.grade = telemetry.grade;
    s.updatedAtMs = performance.now();

    if (!profile) {
      s.riders = [];
      return;
    }

    const ctx = telemetry.elevation;
    if (ctx?.distanceM !== null && ctx?.distanceM !== undefined) {
      s.targetDistanceM = wrapProfileDistance(profile, ctx.distanceM);
    } else {
      const projected = projectOntoProfile(
        profile,
        telemetry.x,
        telemetry.y,
        telemetry.altitude,
        s.targetDistanceM
      );
      s.targetDistanceM = projected && projected.errorM < 80 ? projected.distanceM : null;
    }

    // Coureurs proches : écart temporel converti en distance curviligne (gap < 0 = devant)
    const refSpeed = Math.max(3, s.speedMps);
    s.riders = telemetry.nearbyRiders.map((r) => ({
      id: r.id,
      offsetM: -r.gap * refSpeed,
      wkg: r.wkg,
    }));
  }, [telemetry]);

  return stateRef;
}
