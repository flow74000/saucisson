import type {
  NearbyRider,
  PowerHistoryPoint,
  PowerZone,
  RiderGroup,
  SessionStats,
} from '../../shared/types';

const GROUP_GAP_THRESHOLD_SEC = 2.0;
const MAX_VISIBLE_GROUPS = 5;
const WINDOW_3S_MS = 3_000;
const WINDOW_10S_MS = 10_000;
const WINDOW_30S_MS = 30_000;
const HISTORY_WINDOW_MS = 60_000;
const MAX_HISTORY_BUCKETS = 60;

export function computePowerZone(power: number, ftp: number): PowerZone {
  const ratio = power / Math.max(1, ftp);
  if (ratio < 0.55) return 'Z1';
  if (ratio < 0.75) return 'Z2';
  if (ratio < 0.9) return 'Z3';
  if (ratio < 1.05) return 'Z4';
  if (ratio < 1.2) return 'Z5';
  return 'Z6';
}

export function extractRiderInitials(rawName?: string): string {
  if (!rawName) return '--';
  const withoutTags = rawName.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').trim();
  if (!withoutTags) return '--';

  const anonMatch = withoutTags.match(/^(?:Coureur\s*)?#(\d+)$/i);
  if (anonMatch) {
    return `#${anonMatch[1].slice(-2)}`;
  }

  const tokens = withoutTags
    .replace(/\./g, ' ')
    .split(/\s+/)
    .map((tok) => tok.replace(/[^\p{L}\p{N}-]/gu, ''))
    .filter((tok) => tok.length > 0);

  if (tokens.length === 0) {
    return '--';
  }

  if (tokens.length === 1) {
    const single = tokens[0];
    const hyphenParts = single.split('-').filter((p) => p.length > 0);
    if (hyphenParts.length >= 2) {
      return `${hyphenParts[0][0]}${hyphenParts[1][0]}`.toUpperCase();
    }
    return single.slice(0, 2).toUpperCase();
  }

  const firstChar = tokens[0][0];
  const lastChar = tokens[tokens.length - 1][0];
  return `${firstChar}${lastChar}`.toUpperCase();
}

export interface GroupClusterRiderInput {
  id?: string;
  name?: string;
  /** Écart en secondes par rapport au joueur (négatif = devant, positif = derrière) */
  gapSeconds?: number;
  gap?: number;
  power: number;
  speedKmh?: number;
  speed?: number;
  wkg: number;
}

interface GroupCandidate {
  id?: string;
  name?: string;
  gap: number;
  power: number;
  wkg: number;
  speed: number;
  isSelf: boolean;
}

/**
 * Algorithme de regroupement façon Sauce for Zwift :
 * 1. Trie tous les coureurs filtrés (joueur inclus) du plus en avance (gapSeconds négatif) au plus en retard.
 * 2. Tant que l'écart avec le coureur précédent est <= 2.0s, ils appartiennent au même groupe ; au-delà, nouveau groupe.
 * 3. Calcule size, isPlayerGroup, gapSeconds (arrière du groupe devant / avant du groupe derrière), avgPower, avgSpeed et label.
 * 4. Conserve au maximum les 5 groupes les plus proches centrés autour du groupe du joueur.
 */
export function computeGroups(
  self: { name?: string; power?: number; wkg: number; speedKmh: number },
  riders: GroupClusterRiderInput[]
): RiderGroup[] {
  const candidates: GroupCandidate[] = [
    {
      id: 'self',
      name: self.name ?? 'YOU',
      gap: 0,
      power: Math.max(0, Math.round(self.power ?? 0)),
      wkg: self.wkg,
      speed: self.speedKmh,
      isSelf: true,
    },
    ...riders.map((r) => ({
      id: r.id,
      name: r.name,
      gap: r.gapSeconds ?? r.gap ?? 0,
      power: Math.max(0, Math.round(r.power)),
      wkg: r.wkg,
      speed: r.speedKmh ?? r.speed ?? 0,
      isSelf: false,
    })),
  ].sort((a, b) => a.gap - b.gap);

  const clusters: GroupCandidate[][] = [];
  for (const rider of candidates) {
    const currentCluster = clusters[clusters.length - 1];
    if (!currentCluster) {
      clusters.push([rider]);
      continue;
    }

    const prevRider = currentCluster[currentCluster.length - 1];
    if (rider.gap - prevRider.gap <= GROUP_GAP_THRESHOLD_SEC) {
      currentCluster.push(rider);
    } else {
      clusters.push([rider]);
    }
  }

  const allGroups: RiderGroup[] = clusters.map((members, index) => {
    const size = members.length;
    const isPlayerGroup = members.some((m) => m.isSelf);
    const avgPower = Math.round(
      members.reduce((sum, m) => sum + m.power, 0) / size
    );
    const avgWkg = Number(
      (members.reduce((sum, m) => sum + m.wkg, 0) / size).toFixed(2)
    );
    const avgSpeed = Number(
      (members.reduce((sum, m) => sum + m.speed, 0) / size).toFixed(1)
    );

    let gapSeconds = 0;
    if (!isPlayerGroup) {
      const lastGap = members[members.length - 1].gap;
      const firstGap = members[0].gap;
      // Groupe devant : écart du dernier coureur du groupe ; Groupe derrière : écart du premier coureur
      gapSeconds =
        lastGap < 0 ? Number(lastGap.toFixed(1)) : Number(firstGap.toFixed(1));
    }

    const rankLabel = `G${index + 1}`;
    let label: string;
    let subLabel: string | undefined;

    if (isPlayerGroup) {
      label = 'YOU';
      subLabel = rankLabel;
    } else if (size === 1) {
      label = extractRiderInitials(members[0].name);
    } else {
      label = rankLabel;
    }

    const id = isPlayerGroup
      ? 'group-self'
      : size === 1 && members[0].id
        ? `group-solo-${members[0].id}`
        : `group-${index + 1}`;

    return {
      id,
      size,
      riderCount: size,
      isPlayerGroup,
      isMyGroup: isPlayerGroup,
      gapSeconds,
      gapSec: gapSeconds,
      avgPower,
      avgSpeed,
      speedKmh: avgSpeed,
      avgWkg,
      label,
      subLabel,
    };
  });

  if (allGroups.length <= MAX_VISIBLE_GROUPS) {
    return allGroups;
  }

  const playerIdx = Math.max(
    0,
    allGroups.findIndex((g) => g.isPlayerGroup)
  );
  const start = Math.max(
    0,
    Math.min(allGroups.length - MAX_VISIBLE_GROUPS, playerIdx - 2)
  );
  return allGroups.slice(start, start + MAX_VISIBLE_GROUPS);
}

export function computeDraftMetrics(params: {
  rawDraftWatts?: number;
  speedKmh: number;
  nearbyRiders: NearbyRider[];
}): { draftWatts: number; draftPercent: number } {
  const { rawDraftWatts, speedKmh, nearbyRiders } = params;

  const maxRefDraftWatts = Math.max(
    25,
    98 * Math.min(1.8, Math.pow(Math.max(16, speedKmh) / 36, 2))
  );

  let draftWatts =
    rawDraftWatts !== undefined && rawDraftWatts > 0 ? Math.round(rawDraftWatts) : 0;

  if (draftWatts === 0 && speedKmh > 19) {
    const closestAhead = nearbyRiders
      .filter((r) => r.gap < -0.05 && r.gap >= -2.3)
      .sort((a, b) => b.gap - a.gap)[0];

    if (closestAhead) {
      const proximity = 1 - Math.abs(closestAhead.gap) / 2.4;
      draftWatts = Math.max(0, Math.round(maxRefDraftWatts * proximity * 0.85));
    }
  }

  const draftPercent =
    draftWatts <= 0
      ? 0
      : Math.min(100, Math.max(1, Math.round((draftWatts / maxRefDraftWatts) * 100)));

  return { draftWatts, draftPercent };
}

export interface MetricsTickInput {
  timestamp: number;
  power: number;
  heartRate: number;
  ftp: number;
  speedKmh: number;
  gradePercent: number;
  rawDistanceMeters?: number;
  rawClimbingMeters?: number;
}

interface TimestampedPowerSample {
  timestamp: number;
  power: number;
}

interface BucketedHistoryEntry extends PowerHistoryPoint {
  bucketSec: number;
}

function averagePowerSince(
  samples: TimestampedPowerSample[],
  now: number,
  windowMs: number,
  fallbackPower: number
): number {
  let sum = 0;
  let count = 0;
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i];
    if (now - s.timestamp <= windowMs) {
      sum += s.power;
      count += 1;
    } else {
      break;
    }
  }
  return count > 0 ? sum / count : fallbackPower;
}

export class MetricsEngine {
  private lastTickMs: number | null = null;
  private lastRawDistanceMeters: number | null = null;
  private lastRawClimbingMeters: number | null = null;

  private elapsedSecExact = 0;
  private distanceKmExact = 0;
  private elevationGainMExact = 0;

  private weightedPowerSum = 0;
  private powerWeightSec = 0;
  private maxPower = 0;
  private kjExact = 0;

  /** Échantillons horodatés conservés sur 31 secondes pour calculer 3s, 10s et 30s indépendamment de la fréquence */
  private recentPowerSamples: TimestampedPowerSample[] = [];
  private npWeightedFourthSum = 0;
  private npWeightSec = 0;

  /** Historique 60s agrégé par tranche de 1 seconde pour couvrir exactement 60s même en push haute fréquence */
  private historyBuckets: BucketedHistoryEntry[] = [];

  public reset(): void {
    this.lastTickMs = null;
    this.lastRawDistanceMeters = null;
    this.lastRawClimbingMeters = null;
    this.elapsedSecExact = 0;
    this.distanceKmExact = 0;
    this.elevationGainMExact = 0;
    this.weightedPowerSum = 0;
    this.powerWeightSec = 0;
    this.maxPower = 0;
    this.kjExact = 0;
    this.recentPowerSamples = [];
    this.npWeightedFourthSum = 0;
    this.npWeightSec = 0;
    this.historyBuckets = [];
  }

  public recordTick(input: MetricsTickInput): {
    power3s: number;
    power10s: number;
    sessionStats: SessionStats;
    powerHistory: PowerHistoryPoint[];
  } {
    const now = input.timestamp;
    const isFirstSample = this.lastTickMs === null;
    const dtSec = !isFirstSample
      ? Math.min(5.0, Math.max(0.01, (now - this.lastTickMs!) / 1000))
      : 0;
    this.lastTickMs = now;

    this.elapsedSecExact += dtSec;

    // Distance parcourue
    let stepDistMeters = (Math.max(0, input.speedKmh) * dtSec) / 3.6;
    if (input.rawDistanceMeters !== undefined) {
      if (
        this.lastRawDistanceMeters !== null &&
        input.rawDistanceMeters >= this.lastRawDistanceMeters
      ) {
        const rawDelta = input.rawDistanceMeters - this.lastRawDistanceMeters;
        if (rawDelta < 250) {
          stepDistMeters = rawDelta;
        }
      } else if (isFirstSample) {
        stepDistMeters = 0;
      }
      this.lastRawDistanceMeters = input.rawDistanceMeters;
    }
    this.distanceKmExact += stepDistMeters / 1000;

    // Dénivelé positif cumulé
    if (input.rawClimbingMeters !== undefined) {
      if (
        this.lastRawClimbingMeters !== null &&
        input.rawClimbingMeters > this.lastRawClimbingMeters
      ) {
        const climbDelta = input.rawClimbingMeters - this.lastRawClimbingMeters;
        if (climbDelta < 50) {
          this.elevationGainMExact += climbDelta;
        }
      }
      this.lastRawClimbingMeters = input.rawClimbingMeters;
    } else if (input.gradePercent > 0 && stepDistMeters > 0) {
      this.elevationGainMExact += stepDistMeters * (input.gradePercent / 100);
    }

    const p = Math.max(0, Math.round(input.power));
    if (p > this.maxPower) {
      this.maxPower = p;
    }

    // Fenêtre horodatée pour 3s, 10s et 30s (filtrage strict par timestamp)
    this.recentPowerSamples.push({ timestamp: now, power: p });
    const pruneCutoff = now - (WINDOW_30S_MS + 1_000);
    while (
      this.recentPowerSamples.length > 0 &&
      this.recentPowerSamples[0].timestamp < pruneCutoff
    ) {
      this.recentPowerSamples.shift();
    }

    const power3s = Math.round(
      averagePowerSince(this.recentPowerSamples, now, WINDOW_3S_MS, p)
    );
    const power10s = Math.round(
      averagePowerSince(this.recentPowerSamples, now, WINDOW_10S_MS, p)
    );
    const avg30s = averagePowerSince(this.recentPowerSamples, now, WINDOW_30S_MS, p);

    // Pondération temporelle exacte pour rester invariant si la cadence de push varie (ex: 100ms vs 1s)
    const sampleWeight = isFirstSample ? 0.1 : dtSec;
    this.weightedPowerSum += p * sampleWeight;
    this.powerWeightSec += sampleWeight;
    this.kjExact += (p * dtSec) / 1000;

    this.npWeightedFourthSum += Math.pow(avg30s, 4) * sampleWeight;
    this.npWeightSec += sampleWeight;

    const avgPower = Math.round(this.weightedPowerSum / Math.max(0.1, this.powerWeightSec));
    const normalizedPower = Math.round(
      Math.pow(this.npWeightedFourthSum / Math.max(0.1, this.npWeightSec), 0.25)
    );

    // Historique 60s : 1 barre par seconde mise à jour en direct lors des push rapides
    const bucketSec = Math.floor(now / 1000);
    const zone = computePowerZone(p, input.ftp);
    const hr = Math.max(0, Math.round(input.heartRate));
    const lastBucket = this.historyBuckets[this.historyBuckets.length - 1];

    if (lastBucket && lastBucket.bucketSec === bucketSec) {
      lastBucket.t = now;
      lastBucket.power = p;
      lastBucket.hr = hr;
      lastBucket.zone = zone;
    } else {
      this.historyBuckets.push({
        bucketSec,
        t: now,
        power: p,
        hr,
        zone,
      });
    }

    const historyCutoff = now - HISTORY_WINDOW_MS;
    while (
      this.historyBuckets.length > MAX_HISTORY_BUCKETS ||
      (this.historyBuckets.length > 0 && this.historyBuckets[0].t < historyCutoff)
    ) {
      this.historyBuckets.shift();
    }

    const powerHistory: PowerHistoryPoint[] = this.historyBuckets.map(
      ({ t, power, hr: heart, zone: z }) => ({
        t,
        power,
        hr: heart,
        zone: z,
      })
    );

    return {
      power3s,
      power10s,
      sessionStats: {
        elapsedSec: Math.round(this.elapsedSecExact),
        distanceKm: Number(this.distanceKmExact.toFixed(2)),
        elevationGainM: Math.round(this.elevationGainMExact),
        avgPower,
        normalizedPower,
        maxPower: this.maxPower,
        kj: Math.round(this.kjExact),
      },
      powerHistory,
    };
  }
}
