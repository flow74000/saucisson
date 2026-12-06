import fs from 'fs';
import { join, resolve } from 'path';
import type {
  EffortIntensity,
  NearbyRider,
  PowerSmoothing,
  RouteInfo,
  SimulatorSettings,
  TelemetryData,
} from '../../shared/types';

const MOCK_ROUTE_NAME = 'Watopia — Volcano Circuit';
const MOCK_ROUTE_TOTAL_KM = 24.5;
import {
  MetricsEngine,
  computeDraftMetrics,
  computeGroups,
  computePowerZone,
} from './MetricsEngine';
import {
  MOCK_CIRCUIT_LENGTH_M,
  createLoopedRoadSampler,
  sampleMockCircuit,
  type CircuitSamplePoint,
  type LoopedTrackSampler,
  type RawZwiftRoad,
} from '../../shared/zwiftWorlds';
import {
  buildMockScriptedProfile,
  sampleProfile,
  wrapProfileDistance,
  type ElevationProfile,
} from '../../shared/elevationProfile';
import type { TelemetryListener, TelemetryProvider } from './TelemetryProvider';

function loadWatopiaHillyLoopSampler(): LoopedTrackSampler | null {
  const candidates = [
    join(process.cwd(), 'public', 'maps', 'worlds', '1', 'roads.json'),
    resolve(__dirname, '../renderer/maps/worlds/1/roads.json'),
  ];

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const rawRoads = JSON.parse(fs.readFileSync(filePath, 'utf8')) as RawZwiftRoad[];
      const hillyRoad = rawRoads.find((r) => r.id === 0 && r.looped);
      if (hillyRoad) {
        const sampler = createLoopedRoadSampler(hillyRoad);
        if (sampler) {
          return sampler;
        }
      }
    } catch {
      // Repli automatique sur sampleMockCircuit
    }
  }
  return null;
}

interface InternalRiderState {
  id: string;
  name: string;
  team: string;
  weightKg: number;
  anchorGap: number;
  gap: number;
  wkg: number;
  power: number;
  heartRate: number;
  speed: number;
  draft: number;
  baseFactor: number;
  phaseOffset: number;
}

const INITIAL_RIDERS: Array<{
  id: string;
  name: string;
  team: string;
  weightKg: number;
  initialGap: number;
  baseFactor: number;
}> = [
  // Échappée de 3 coureurs devant (~ -11s)
  { id: '101001', name: 'G. Bean', team: 'C9S', weightKg: 74, initialGap: -12.1, baseFactor: 1.07 },
  { id: '101002', name: 'H. Polman', team: 'SAUC', weightKg: 78, initialGap: -11.4, baseFactor: 1.05 },
  { id: '101003', name: 'M. Esparza', team: 'C9S', weightKg: 71, initialGap: -10.8, baseFactor: 1.04 },
  // Peloton du joueur (4 coureurs autour de 0s + le joueur = 5 coureurs)
  { id: '101004', name: 'T. Präger', team: 'C9S', weightKg: 76, initialGap: -1.3, baseFactor: 1.01 },
  { id: '101005', name: 'J. Snijder', team: 'SAUC', weightKg: 75, initialGap: -0.6, baseFactor: 1.0 },
  { id: '101006', name: 'M. Brooks', team: 'SAUC', weightKg: 72, initialGap: 0.6, baseFactor: 0.99 },
  { id: '101007', name: 'P. Cox', team: 'C9S', weightKg: 80, initialGap: 1.3, baseFactor: 0.98 },
  // Groupe de chasse derrière (~ +7.5s)
  { id: '101008', name: 'H. Saris', team: 'SAUC', weightKg: 69, initialGap: 7.4, baseFactor: 0.95 },
  { id: '101009', name: 'F. Zwart', team: 'C9S', weightKg: 77, initialGap: 8.1, baseFactor: 0.94 },
  // Coureur lâché (~ +14s)
  { id: '101010', name: 'J. Diepenbroek', team: 'SAUC', weightKg: 82, initialGap: 14.2, baseFactor: 0.9 },
];

export class MockTelemetryProvider implements TelemetryProvider {
  private settings: SimulatorSettings;
  private readonly metricsEngine = new MetricsEngine();
  private listeners = new Set<TelemetryListener>();
  private timer: NodeJS.Timeout | null = null;
  private tickCount = 0;
  private powerSmoothing: PowerSmoothing = '3s';

  private currentPower: number;
  private currentHr: number;
  private currentCadence: number;
  private currentSpeed: number;
  private currentGrade: number;
  private currentDraft: number;
  private powerDrift = 0;
  private gradeDrift = 0;
  private loopDistanceMeters = 0;
  private readonly watopiaSampler: LoopedTrackSampler | null;
  /** Profil altimétrique scripté (plat, bosse 6 %, mur 11 %, descente) calé sur la longueur de la boucle */
  private readonly scriptedProfile: ElevationProfile;
  private riders: InternalRiderState[];
  private latestTelemetry: TelemetryData | null = null;

  constructor(initialSettings?: Partial<SimulatorSettings>) {
    this.settings = {
      weightKg: initialSettings?.weightKg ?? 80,
      ftp: initialSettings?.ftp ?? 280,
      intensity: initialSettings?.intensity ?? 'endurance',
    };

    const startPower = Math.round(
      this.settings.ftp * this.getIntensityRatio(this.settings.intensity)
    );
    this.currentPower = startPower;
    this.currentHr = 136;
    this.currentCadence = 88;
    this.currentGrade = 1.2;
    this.currentDraft = 48;
    this.currentSpeed = 35.5;
    this.watopiaSampler = loadWatopiaHillyLoopSampler();
    this.scriptedProfile = buildMockScriptedProfile(
      this.watopiaSampler?.totalLengthMeters ?? MOCK_CIRCUIT_LENGTH_M
    );

    this.riders = INITIAL_RIDERS.map((r, index) => {
      const wkg = Number(((startPower / this.settings.weightKg) * r.baseFactor).toFixed(2));
      return {
        id: r.id,
        name: r.name,
        team: r.team,
        weightKg: r.weightKg,
        anchorGap: r.initialGap,
        gap: r.initialGap,
        wkg,
        power: Math.round(wkg * r.weightKg),
        heartRate: 145 + (index % 5) * 4,
        speed: 35.5,
        draft: index % 3 === 0 ? 0 : 52,
        baseFactor: r.baseFactor,
        phaseOffset: index * 0.85,
      };
    });
  }

  public setPowerSmoothing(smoothing: PowerSmoothing): void {
    this.powerSmoothing = smoothing;
  }

  public start(): void {
    if (this.timer) {
      return;
    }
    this.emitStep();
    // Simulation fluide à 500 ms (2 Hz) permettant d'observer aussi la réactivité 1s vs 3s en mode Simulateur
    this.timer = setInterval(() => {
      this.emitStep();
    }, 500);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public resetSession(): void {
    this.metricsEngine.reset();
    this.loopDistanceMeters = 0;
    if (this.timer) {
      this.emitStep();
    }
  }

  public onTelemetry(listener: TelemetryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getLatestTelemetry(): TelemetryData | null {
    return this.latestTelemetry;
  }

  public updateSettings(partial: Partial<SimulatorSettings>): SimulatorSettings {
    const weightKg =
      partial.weightKg !== undefined
        ? Math.min(150, Math.max(40, Number(partial.weightKg)))
        : this.settings.weightKg;
    const ftp =
      partial.ftp !== undefined
        ? Math.min(550, Math.max(100, Math.round(Number(partial.ftp))))
        : this.settings.ftp;
    const intensity = partial.intensity ?? this.settings.intensity;

    this.settings = { weightKg, ftp, intensity };
    return { ...this.settings };
  }

  public getSettings(): SimulatorSettings {
    return { ...this.settings };
  }

  private getIntensityRatio(intensity: EffortIntensity): number {
    switch (intensity) {
      case 'endurance':
        return 0.66;
      case 'threshold':
        return 0.98;
      case 'sprint':
        return 1.85;
    }
  }

  private computeEquilibriumSpeedKmh(
    effectivePowerW: number,
    weightKg: number,
    gradePercent: number
  ): number {
    const totalMass = weightKg + 8.5;
    const g = 9.81;
    const slope = gradePercent / 100;
    const crr = 0.004;
    const cda = 0.32;
    const airDensity = 1.225;

    let low = 2.0;
    let high = 22.0;
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) / 2;
      const gravityForce = totalMass * g * slope;
      const rollingForce = totalMass * g * crr;
      const aeroForce = 0.5 * airDensity * cda * mid * mid;
      const requiredPower = Math.max(0, (gravityForce + rollingForce + aeroForce) * mid);
      if (requiredPower < effectivePowerW) {
        low = mid;
      } else {
        high = mid;
      }
    }
    return ((low + high) / 2) * 3.6;
  }

  private sampleTrackAt(distanceMeters: number): CircuitSamplePoint {
    if (this.watopiaSampler) {
      return this.watopiaSampler.sampleAtDistance(distanceMeters);
    }
    return sampleMockCircuit(distanceMeters);
  }

  private emitStep(): void {
    this.tickCount += 1;
    const t = this.tickCount;
    const now = Date.now();
    const { weightKg, ftp, intensity } = this.settings;

    // 1. Avancement physique sur Watopia Hilly Loop (roadId=0) ou le circuit fermé de repli
    const dtStepSec = this.tickCount === 1 ? 0 : 0.5;
    this.loopDistanceMeters += (Math.max(5, this.currentSpeed) / 3.6) * dtStepSec;
    const playerTrackPos = this.sampleTrackAt(this.loopDistanceMeters);
    const profileDistanceM = wrapProfileDistance(this.scriptedProfile, this.loopDistanceMeters);
    const profileSample = sampleProfile(this.scriptedProfile, profileDistanceM);

    this.gradeDrift = this.gradeDrift * 0.88 + (Math.random() - 0.5) * 0.16;
    const targetGrade = profileSample.grade + this.gradeDrift;
    this.currentGrade = Math.max(
      -12.0,
      Math.min(14.0, this.currentGrade + (targetGrade - this.currentGrade) * 0.45)
    );

    // 2. Puissance progressive du joueur
    const baseRatio = this.getIntensityRatio(intensity);
    const waveAmplitude =
      intensity === 'sprint' ? 0.18 : intensity === 'threshold' ? 0.05 : 0.06;
    const wave =
      Math.sin(t * 0.22) * waveAmplitude * ftp +
      Math.cos(t * 0.09) * (waveAmplitude * 0.5) * ftp;
    const climbBoost = Math.max(0, this.currentGrade) * (ftp * 0.018);

    this.powerDrift = this.powerDrift * 0.8 + (Math.random() - 0.5) * (ftp * 0.045);
    const targetPower = Math.max(60, ftp * baseRatio + wave + climbBoost + this.powerDrift);

    const smoothing = intensity === 'sprint' ? 0.42 : 0.32;
    this.currentPower = Math.max(
      50,
      this.currentPower + (targetPower - this.currentPower) * smoothing
    );
    const roundedPower = Math.round(this.currentPower);

    // 3. Fréquence cardiaque avec inertie physiologique
    const intensityRatioActual = roundedPower / Math.max(1, ftp);
    const targetHr = Math.min(
      194,
      Math.max(98, 96 + intensityRatioActual * 72 + Math.sin(t * 0.07) * 1.5)
    );
    this.currentHr = this.currentHr + (targetHr - this.currentHr) * 0.06;
    const heartRate = Math.round(this.currentHr);

    // 4. Cadence fluide
    const baseCadence =
      intensity === 'sprint' ? 108 : intensity === 'threshold' ? 93 : 86;
    const gradePenalty = Math.max(0, this.currentGrade - 2) * 1.6;
    const targetCadence =
      baseCadence - gradePenalty + Math.sin(t * 0.18) * 2.5 + (Math.random() - 0.5) * 2.0;
    this.currentCadence = Math.max(
      62,
      Math.min(124, this.currentCadence + (targetCadence - this.currentCadence) * 0.3)
    );
    const cadence = Math.round(this.currentCadence);

    // 5. Peloton simulé en plusieurs groupes réalistes
    const pelotonBaseWkg =
      intensity === 'sprint' ? 5.2 : intensity === 'threshold' ? 3.7 : 2.75;

    for (const rider of this.riders) {
      const surge =
        Math.sin(t * 0.11 + rider.phaseOffset * 1.7) > 0.88 ? 1.85 : 0;
      const riderTargetWkg =
        pelotonBaseWkg * rider.baseFactor +
        surge +
        Math.sin(t * 0.14 + rider.phaseOffset) * 0.32 +
        Math.max(0, this.currentGrade) * 0.08 +
        (Math.random() - 0.5) * 0.12;

      rider.wkg = Math.max(
        1.4,
        Number((rider.wkg + (riderTargetWkg - rider.wkg) * 0.38).toFixed(2))
      );
      rider.power = Math.round(rider.wkg * rider.weightKg);

      const riderTargetHr = Math.min(196, Math.max(108, 102 + rider.wkg * 18.5));
      rider.heartRate = Math.round(
        rider.heartRate + (riderTargetHr - rider.heartRate) * 0.12
      );

      const relativeDelta = ((roundedPower / weightKg) - rider.wkg) * 0.09;
      const anchorPull = (rider.anchorGap - rider.gap) * 0.04;
      rider.gap = Math.max(
        -22,
        Math.min(22, Number((rider.gap + relativeDelta + anchorPull).toFixed(1)))
      );
    }

    const orderedInternal = [...this.riders].sort((a, b) => a.gap - b.gap);

    for (let i = 0; i < orderedInternal.length; i++) {
      const r = orderedInternal[i];
      let gapToAhead = Number.POSITIVE_INFINITY;
      if (i > 0) {
        gapToAhead = r.gap - orderedInternal[i - 1].gap;
      }
      if (r.gap > 0 && r.gap < gapToAhead) {
        gapToAhead = r.gap;
      }

      const targetRiderDraft =
        gapToAhead <= 1.4 ? Math.round(78 * (1 - gapToAhead / 1.5)) : 0;
      r.draft = Math.max(0, Math.round(r.draft * 0.5 + targetRiderDraft * 0.5));

      const riderEqSpeed = this.computeEquilibriumSpeedKmh(
        r.power + r.draft,
        r.weightKg,
        this.currentGrade
      );
      r.speed = Number((r.speed + (riderEqSpeed - r.speed) * 0.3).toFixed(1));
    }

    const refSpeedMps = Math.max(5.5, this.currentSpeed / 3.6);
    const sortedRiders: NearbyRider[] = orderedInternal.map((r, idx) => {
      const riderArcDist = this.loopDistanceMeters - r.gap * refSpeedMps;
      const rPos = this.sampleTrackAt(riderArcDist);
      // Léger décalage latéral en éventail pour visualiser distinctement le peloton sur le radar
      const laneOffset =
        ((idx % 3) - 1) * 2.4 + Math.sin(t * 0.09 + r.phaseOffset) * 0.85;
      const rx = rPos.x - Math.sin(rPos.heading) * laneOffset;
      const ry = rPos.y + Math.cos(rPos.heading) * laneOffset;

      return {
        id: r.id,
        name: r.name,
        team: r.team,
        gap: r.gap,
        wkg: r.wkg,
        power: r.power,
        heartRate: r.heartRate,
        speed: r.speed,
        draft: r.draft,
        x: Number(rx.toFixed(2)),
        y: Number(ry.toFixed(2)),
      };
    });

    // 6. Draft réaliste du joueur (oscille naturellement en peloton et selon la vitesse)
    const closestAhead = sortedRiders
      .filter((r) => r.gap < -0.05 && r.gap >= -2.4)
      .sort((a, b) => b.gap - a.gap)[0];

    let targetDraft = 0;
    if (closestAhead && this.currentSpeed > 20) {
      const proximityFactor = 1 - Math.abs(closestAhead.gap) / 2.5;
      const speedFactor = Math.min(1.45, Math.pow(this.currentSpeed / 36, 2));
      const slipstreamWave = 0.88 + Math.sin(t * 0.31) * 0.12;
      targetDraft = 96 * proximityFactor * speedFactor * slipstreamWave;
    }
    this.currentDraft = Math.max(
      0,
      this.currentDraft + (targetDraft - this.currentDraft) * 0.38
    );

    const { draftWatts, draftPercent } = computeDraftMetrics({
      rawDraftWatts: Math.round(this.currentDraft),
      speedKmh: this.currentSpeed,
      nearbyRiders: sortedRiders,
    });

    const eqSpeed = this.computeEquilibriumSpeedKmh(
      roundedPower + draftWatts,
      weightKg,
      this.currentGrade
    );
    this.currentSpeed = this.currentSpeed + (eqSpeed - this.currentSpeed) * 0.25;
    const roundedSpeed = Number(this.currentSpeed.toFixed(1));
    const roundedGrade = Number(this.currentGrade.toFixed(1));

    // 7. Calcul centralisé via MetricsEngine (fenêtres glissantes par timestamp 3s / 10s / 30s NP)
    const { power3s, power10s, sessionStats, powerHistory } =
      this.metricsEngine.recordTick({
        timestamp: now,
        power: roundedPower,
        heartRate,
        ftp,
        speedKmh: roundedSpeed,
        gradePercent: roundedGrade,
      });

    const wkg = Number((power3s / weightKg).toFixed(2));
    const powerZone = computePowerZone(power3s, ftp);
    const groups = computeGroups(
      { power: power3s, wkg, speedKmh: roundedSpeed },
      sortedRiders
    );

    const mockDistanceKm = sessionStats.distanceKm;
    const mockRemainingKm = Math.max(
      0,
      Number((MOCK_ROUTE_TOTAL_KM - mockDistanceKm).toFixed(2))
    );
    const mockAvgSpeedKmh =
      sessionStats.elapsedSec >= 15 && mockDistanceKm > 0.1
        ? (mockDistanceKm / sessionStats.elapsedSec) * 3600
        : 0;
    const mockEffectiveSpeedKmh =
      mockAvgSpeedKmh > 3 && roundedSpeed > 3
        ? mockAvgSpeedKmh * 0.65 + roundedSpeed * 0.35
        : Math.max(mockAvgSpeedKmh, roundedSpeed);
    const mockEtaSec =
      mockRemainingKm <= 0
        ? 0
        : mockEffectiveSpeedKmh > 3
          ? Math.round((mockRemainingKm / mockEffectiveSpeedKmh) * 3600)
          : null;

    const routeInfo: RouteInfo = {
      routeName: MOCK_ROUTE_NAME,
      elapsedTimeSec: sessionStats.elapsedSec,
      distanceKm: mockDistanceKm,
      totalDistanceKm: MOCK_ROUTE_TOTAL_KM,
      remainingDistanceKm: mockRemainingKm,
      elevationGainM: sessionStats.elevationGainM,
      etaSec: mockEtaSec,
    };

    const telemetry: TelemetryData = {
      timestamp: now,
      power: roundedPower,
      power3s,
      power10s,
      wkg,
      weightKg,
      ftp,
      powerZone,
      powerSmoothing: this.powerSmoothing,
      heartRate,
      cadence,
      speed: roundedSpeed,
      grade: roundedGrade,
      worldId: 1,
      roadId: 0,
      x: Number(playerTrackPos.x.toFixed(2)),
      y: Number(playerTrackPos.y.toFixed(2)),
      altitude: Number(profileSample.altitude.toFixed(1)),
      heading: Number(playerTrackPos.heading.toFixed(4)),
      elevation: {
        source: 'mock-scripted',
        reverse: false,
        distanceM: Number(profileDistanceM.toFixed(1)),
        lengthM: Number(this.scriptedProfile.lengthM.toFixed(1)),
      },
      draft: draftWatts,
      draftWatts,
      draftPercent,
      nearbyRiders: sortedRiders,
      groups,
      sessionStats,
      routeInfo,
      powerHistory,
    };

    this.latestTelemetry = telemetry;
    for (const listener of this.listeners) {
      listener(telemetry);
    }
  }
}
