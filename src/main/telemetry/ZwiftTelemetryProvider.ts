import type {
  MainRiderProfile,
  ManualMainProfileInput,
  MonitorLoginPayload,
  NearbyRider,
  PowerSmoothing,
  RiderGroup,
  RouteInfo,
  SimulatorSettings,
  TelemetryData,
  ZwiftConnectionStatus,
  ZwiftStatusState,
} from '../../shared/types';
import {
  MetricsEngine,
  computeDraftMetrics,
  computeGroups,
  computePowerZone,
} from './MetricsEngine';
import { courseIdToWorldId } from '../../shared/zwiftWorlds';
import { getZwiftRouteMeta } from '../../shared/zwiftRoutes';
import type { TelemetryListener, TelemetryProvider } from './TelemetryProvider';
import { ZwiftAuth, type ZwiftPersistenceAdapter } from './zwift/ZwiftAuth';
import {
  ZwiftUdpClient,
  type ParsedRiderState,
  type WorldTelemetryBatch,
} from './zwift/ZwiftUdpClient';

const RIDER_STALE_TIMEOUT_MS = 25_000;
const LEADER_GAP_FRESH_MS = 12_000;
const MAX_NEARBY_RIDERS = 10;
const FAST_EMIT_INTERVAL_MS = 200; // 5 Hz pour les métriques rapides du joueur
const SLOW_CLUSTER_INTERVAL_MS = 1000; // 1 Hz pour le tri Nearby & le clustering Pelotons
const MIN_GAP_SPEED_MPS = 5.0;
const MAX_CONCURRENT_PROFILE_LOOKUPS = 6;

interface TrackedWorldRider {
  athleteId: number;
  state: ParsedRiderState;
  name: string;
  team: string;
  weightKg: number;
  power: number;
  heartRate: number;
  speedKmh: number;
  draftWatts: number;
  wkg: number;
  gapSeconds: number;
  hasComputedGap: boolean;
  leaderGapMs?: number;
  leaderGapUpdatedAtMs?: number;
  lastSeenMs: number;
}

export type ZwiftStatusListener = (status: ZwiftStatusState) => void;

export class ZwiftTelemetryProvider implements TelemetryProvider {
  private readonly auth: ZwiftAuth;
  private readonly udpClient: ZwiftUdpClient;
  private readonly metricsEngine = new MetricsEngine();

  private telemetryListeners = new Set<TelemetryListener>();
  private statusListeners = new Set<ZwiftStatusListener>();

  private active = false;
  private emitIntervalTimer: NodeJS.Timeout | null = null;
  private lastSlowComputeMs = 0;
  private cachedNearbyRiders: NearbyRider[] = [];
  private cachedGroups: RiderGroup[] = [];

  private status: ZwiftConnectionStatus = 'disconnected';
  private lastError: string | null = null;
  private syncingMainProfile = false;
  private watchedRiderId: number | null = null;
  private powerSmoothing: PowerSmoothing = '3s';

  private fallbackSettings: SimulatorSettings = {
    weightKg: 80,
    ftp: 280,
    intensity: 'endurance',
  };

  /** Tous les PlayerState actifs reçus en UDP (jamais tronqué à 10 éléments) */
  private worldRidersMap = new Map<number, TrackedWorldRider>();
  private mainLeaderGap: { gapMs: number; updatedAtMs: number } | null = null;
  /** Échelle mètres par unité de roadCompletion (0..1_000_000), calibrée par roadId */
  private roadMetersPerCompletion = new Map<string, number>();
  /** Facteur de conversion eventDistance -> mètres (auto-calibré entre cm=0.01 et m=1.0) */
  private eventDistanceScale: number | null = null;
  private inFlightProfileCount = 0;
  private latestTelemetry: TelemetryData | null = null;

  private currentPower = 0;
  private currentHr = 0;
  private currentCadence = 0;
  private currentSpeedKmh = 0;
  private currentGradePercent = 0;
  private currentHeadingRad = 0;
  private currentDraftWatts = 0;
  private lastMainState: ParsedRiderState | null = null;
  private prevMainX: number | null = null;
  private prevMainY: number | null = null;

  constructor(persistence: ZwiftPersistenceAdapter) {
    this.auth = new ZwiftAuth(persistence);
    this.udpClient = new ZwiftUdpClient(this.auth);

    this.udpClient.on('state-change', (nextState: ZwiftConnectionStatus) => {
      if (!this.active) return;
      this.setStatus(nextState, null);
    });

    this.udpClient.on('error', (err: Error) => {
      this.setStatus('error', err.message);
    });

    this.udpClient.on('world-packet', (batch: WorldTelemetryBatch) => {
      this.handleWorldBatch(batch);
    });
  }

  public setPowerSmoothing(smoothing: PowerSmoothing): void {
    this.powerSmoothing = smoothing;
  }

  public start(): void {
    if (this.active) {
      return;
    }
    this.active = true;

    // Boucle d'émission fixe à 5 Hz (200 ms) découplée de la réception UDP brute
    if (!this.emitIntervalTimer) {
      this.emitIntervalTimer = setInterval(() => {
        if (this.active && this.lastMainState) {
          this.emitCurrentSnapshot(Date.now());
        }
      }, FAST_EMIT_INTERVAL_MS);
    }

    const cachedMain = this.auth.getMainProfile();
    if (
      cachedMain &&
      this.status === 'disconnected' &&
      this.auth.hasSavedMonitorCredentials()
    ) {
      void this.reconnectSavedMonitor().catch(() => {});
    }
  }

  public stop(): void {
    this.active = false;
    if (this.emitIntervalTimer) {
      clearInterval(this.emitIntervalTimer);
      this.emitIntervalTimer = null;
    }
    this.udpClient.stop();
    this.watchedRiderId = null;
    if (
      this.status === 'connected' ||
      this.status === 'connecting_udp' ||
      this.status === 'waiting_for_rider'
    ) {
      this.setStatus('disconnected', null);
    }
  }

  public resetSession(): void {
    this.metricsEngine.reset();
    if (this.active && this.lastMainState) {
      this.emitCurrentSnapshot(Date.now());
    }
  }

  public onTelemetry(listener: TelemetryListener): () => void {
    this.telemetryListeners.add(listener);
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  public onStatusChange(listener: ZwiftStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public getLatestTelemetry(): TelemetryData | null {
    return this.latestTelemetry;
  }

  public updateSettings(settings: Partial<SimulatorSettings>): SimulatorSettings {
    this.fallbackSettings = {
      ...this.fallbackSettings,
      ...settings,
    };
    return { ...this.fallbackSettings };
  }

  public getSettings(): SimulatorSettings {
    const main = this.auth.getMainProfile();
    return {
      weightKg: main?.weightKg ?? this.fallbackSettings.weightKg,
      ftp: main?.ftp ?? this.fallbackSettings.ftp,
      intensity: this.fallbackSettings.intensity,
    };
  }

  public getZwiftStatus(): ZwiftStatusState {
    const main = this.auth.getMainProfile();
    return {
      status: this.status,
      lastError: this.lastError,
      syncingMainProfile: this.syncingMainProfile,
      mainProfile: main ? { ...main } : null,
      monitorRiderId: this.auth.getMonitorRiderId(),
      savedMonitorEmail: this.auth.getSavedMonitorEmail(),
      hasSavedMonitorCredentials: this.auth.hasSavedMonitorCredentials(),
      udpServerInfo: this.udpClient.getActiveUdpServerLabel(),
    };
  }

  public async syncMainProfileOnce(
    email: string,
    password: string
  ): Promise<ZwiftStatusState> {
    const prevId = this.auth.getMainProfile()?.riderId ?? null;
    this.syncingMainProfile = true;
    this.lastError = null;
    this.emitStatusSnapshot();

    try {
      const synced: MainRiderProfile = await this.auth.syncMainProfileOnce(email, password);
      this.syncingMainProfile = false;

      if (this.active) {
        await this.attachOrRestartUdpIfMonitorReady(synced.riderId, prevId);
      } else {
        this.emitStatusSnapshot();
      }
      return this.getZwiftStatus();
    } catch (err) {
      this.syncingMainProfile = false;
      const msg =
        err instanceof Error
          ? err.message
          : 'Échec de la synchronisation ponctuelle du profil principal.';
      this.lastError = msg;
      this.emitStatusSnapshot();
      return this.getZwiftStatus();
    }
  }

  public async saveMainProfileManual(
    input: ManualMainProfileInput
  ): Promise<ZwiftStatusState> {
    const prevId = this.auth.getMainProfile()?.riderId ?? null;
    try {
      const saved = this.auth.saveMainProfileManual(input);
      this.lastError = null;
      if (this.active) {
        await this.attachOrRestartUdpIfMonitorReady(saved.riderId, prevId);
      } else {
        this.emitStatusSnapshot();
      }
      return this.getZwiftStatus();
    } catch (err) {
      this.lastError =
        err instanceof Error ? err.message : 'Valeurs de profil invalides.';
      this.emitStatusSnapshot();
      return this.getZwiftStatus();
    }
  }

  private async attachOrRestartUdpIfMonitorReady(
    nextRiderId: number,
    prevRiderId: number | null
  ): Promise<void> {
    const isUdpRunning =
      this.status === 'connected' ||
      this.status === 'connecting_udp' ||
      this.status === 'waiting_for_rider';

    if (isUdpRunning && prevRiderId !== nextRiderId) {
      this.resetMetrics();
      this.watchedRiderId = nextRiderId;
      await this.udpClient.start(nextRiderId);
      this.emitStatusSnapshot();
      return;
    }

    if (!isUdpRunning && this.auth.hasSavedMonitorCredentials()) {
      await this.reconnectSavedMonitor();
      return;
    }

    this.emitStatusSnapshot();
  }

  public async loginMonitor(payload: MonitorLoginPayload): Promise<ZwiftStatusState> {
    this.udpClient.stop();
    this.resetMetrics();
    this.setStatus('authenticating', null);

    try {
      await this.auth.loginMonitorWithPassword(payload);
      const cachedMain = this.auth.getMainProfile();
      if (!cachedMain) {
        this.setStatus(
          'disconnected',
          'Compte Monitor enregistré. Synchronisez ou saisissez maintenant le profil du coureur principal à suivre.'
        );
        return this.getZwiftStatus();
      }

      this.watchedRiderId = cachedMain.riderId;
      await this.udpClient.start(cachedMain.riderId);
      return this.getZwiftStatus();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Erreur lors de la connexion du compte Monitor.';
      this.setStatus('error', message);
      return this.getZwiftStatus();
    }
  }

  public async reconnectSavedMonitor(): Promise<ZwiftStatusState> {
    const cachedMain = this.auth.getMainProfile();
    if (!cachedMain) {
      this.setStatus(
        'disconnected',
        'Veuillez d’abord synchroniser ou saisir manuellement le profil du coureur principal à suivre.'
      );
      return this.getZwiftStatus();
    }

    this.udpClient.stop();
    this.resetMetrics();
    this.setStatus('authenticating', null);

    try {
      await this.auth.loginMonitorWithSavedToken();
      this.watchedRiderId = cachedMain.riderId;
      await this.udpClient.start(cachedMain.riderId);
      return this.getZwiftStatus();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Impossible de restaurer la session du compte Monitor.';
      this.setStatus('error', message);
      return this.getZwiftStatus();
    }
  }

  public async disconnectMonitor(): Promise<ZwiftStatusState> {
    this.udpClient.stop();
    this.auth.clearMonitorSession(false);
    this.watchedRiderId = null;
    this.resetMetrics();
    this.setStatus('disconnected', null);
    return this.getZwiftStatus();
  }

  public async clearMonitorCredentials(): Promise<ZwiftStatusState> {
    this.udpClient.stop();
    this.auth.clearMonitorSession(true);
    this.watchedRiderId = null;
    this.resetMetrics();
    this.setStatus('disconnected', null);
    return this.getZwiftStatus();
  }

  private resetMetrics(): void {
    this.lastSlowComputeMs = 0;
    this.cachedNearbyRiders = [];
    this.cachedGroups = [];
    this.metricsEngine.reset();
    this.worldRidersMap.clear();
    this.mainLeaderGap = null;
    this.roadMetersPerCompletion.clear();
    this.eventDistanceScale = null;
    this.currentPower = 0;
    this.currentHr = 0;
    this.currentCadence = 0;
    this.currentSpeedKmh = 0;
    this.currentGradePercent = 0;
    this.currentHeadingRad = 0;
    this.currentDraftWatts = 0;
    this.lastMainState = null;
    this.prevMainX = null;
    this.prevMainY = null;
  }

  private emitStatusSnapshot(): void {
    const snapshot = this.getZwiftStatus();
    for (const listener of this.statusListeners) {
      listener(snapshot);
    }
  }

  private setStatus(nextStatus: ZwiftConnectionStatus, errorMessage: string | null): void {
    this.status = nextStatus;
    this.lastError = errorMessage;
    this.emitStatusSnapshot();
  }

  private handleWorldBatch(batch: WorldTelemetryBatch): void {
    const targetId = this.watchedRiderId ?? this.auth.getMainProfile()?.riderId;
    if (!targetId) {
      return;
    }

    const now = Date.now();

    for (const state of batch.riderStates) {
      if (state.athleteId === targetId) {
        this.applyMainRiderState(state);
      }
    }

    if (!this.lastMainState) {
      return;
    }

    const mainLeaderGapMs = batch.eventGapToLeaderMs.get(targetId);
    if (mainLeaderGapMs !== undefined) {
      this.mainLeaderGap = { gapMs: mainLeaderGapMs, updatedAtMs: now };
    }

    for (const [athleteId, gapMs] of batch.eventGapToLeaderMs.entries()) {
      if (athleteId === targetId) continue;
      const existing = this.worldRidersMap.get(athleteId);
      if (existing) {
        existing.leaderGapMs = gapMs;
        existing.leaderGapUpdatedAtMs = now;
      }
    }

    for (const state of batch.riderStates) {
      if (state.athleteId === targetId) {
        continue;
      }
      if (state.courseId !== this.lastMainState.courseId) {
        continue;
      }
      const riderLeaderGapMs = batch.eventGapToLeaderMs.get(state.athleteId);
      this.upsertWorldRider(state, now, riderLeaderGapMs);
    }
  }

  private applyMainRiderState(ps: ParsedRiderState): boolean {
    const prev = this.lastMainState;
    if (prev && ps.worldTime < prev.worldTime) {
      return false;
    }

    this.currentPower = ps.power;
    this.currentHr = ps.heartRate;
    this.currentCadence = ps.cadenceRpm;
    this.currentSpeedKmh = ps.speedKmh;
    this.currentDraftWatts = ps.draftWatts;

    if (prev && ps.distanceMeters > prev.distanceMeters) {
      const deltaDist = ps.distanceMeters - prev.distanceMeters;
      const deltaAltMeters = (ps.altitudeZ - prev.altitudeZ) / 100;
      if (deltaDist >= 1 && deltaDist < 80) {
        const slope = Math.max(-25, Math.min(25, (deltaAltMeters / deltaDist) * 100));
        this.currentGradePercent = this.currentGradePercent * 0.72 + slope * 0.28;
      }

      // Auto-calibration de l'unité eventDistance (cm vs m) sur le déplacement réel du joueur
      if (
        ps.eventSubgroupId > 0 &&
        prev.eventSubgroupId === ps.eventSubgroupId &&
        deltaDist >= 2 &&
        deltaDist < 100 &&
        ps.eventDistance > prev.eventDistance
      ) {
        const deltaEventRaw = ps.eventDistance - prev.eventDistance;
        const ratio = deltaEventRaw / deltaDist;
        if (ratio > 40 && ratio < 200) {
          this.eventDistanceScale = 0.01;
        } else if (ratio > 0.4 && ratio < 2.5) {
          this.eventDistanceScale = 1.0;
        }
      }

      // Auto-calibration de l'échelle mètres / roadCompletion sur la route courante
      if (
        ps.courseId === prev.courseId &&
        ps.roadId === prev.roadId &&
        ps.reverse === prev.reverse &&
        deltaDist >= 2 &&
        deltaDist < 100
      ) {
        const deltaComp = ps.roadCompletion - prev.roadCompletion;
        if (deltaComp > 50 && deltaComp < 150_000) {
          const instScale = deltaDist / deltaComp;
          if (instScale > 0.0002 && instScale < 0.2) {
            const roadKey = `${ps.courseId}-${ps.roadId}`;
            const prevScale = this.roadMetersPerCompletion.get(roadKey);
            this.roadMetersPerCompletion.set(
              roadKey,
              prevScale !== undefined ? prevScale * 0.75 + instScale * 0.25 : instScale
            );
          }
        }
      }
    }

    if (prev) {
      const stepDx = ps.x - prev.x;
      const stepDy = ps.y - prev.y;
      if (Math.hypot(stepDx, stepDy) >= 35) {
        this.currentHeadingRad = Math.atan2(stepDy, stepDx);
      }
      this.prevMainX = prev.x;
      this.prevMainY = prev.y;
    } else if (ps.headingMicrorads !== 0) {
      this.currentHeadingRad = ps.headingMicrorads / 1_000_000;
    }
    this.lastMainState = ps;
    return true;
  }

  private normalizeRoadCompletionDelta(rawDelta: number): number {
    if (rawDelta > 500_000) {
      return rawDelta - 1_000_000;
    }
    if (rawDelta < -500_000) {
      return rawDelta + 1_000_000;
    }
    return rawDelta;
  }

  private computeRiderGapSeconds(
    main: ParsedRiderState,
    rider: TrackedWorldRider,
    now: number
  ): number {
    const other = rider.state;

    // 1. Priorité aux écarts officiels EventPositions lorsqu'ils sont frais en événement
    if (
      main.eventSubgroupId > 0 &&
      this.mainLeaderGap &&
      now - this.mainLeaderGap.updatedAtMs <= LEADER_GAP_FRESH_MS &&
      rider.leaderGapMs !== undefined &&
      rider.leaderGapUpdatedAtMs !== undefined &&
      now - rider.leaderGapUpdatedAtMs <= LEADER_GAP_FRESH_MS
    ) {
      return Number(((rider.leaderGapMs - this.mainLeaderGap.gapMs) / 1000).toFixed(2));
    }

    const mainSpeedMps = Math.max(0, main.speedKmh / 3.6);
    const otherSpeedMps = Math.max(0, other.speedKmh / 3.6);
    const avgSpeedMps = Math.max(MIN_GAP_SPEED_MPS, (mainSpeedMps + otherSpeedMps) / 2);

    // Compensation de l'âge du paquet UDP du coureur distant (jusqu'à 25s)
    const lagSec =
      main.worldTime > 0 && other.worldTime > 0
        ? Math.max(0, Math.min(25, (main.worldTime - other.worldTime) / 1000))
        : Math.max(0, Math.min(25, (now - rider.lastSeenMs) / 1000));
    const lagAdvanceMeters = otherSpeedMps > 0.5 ? otherSpeedMps * lagSec : 0;

    // 2. En événement : distance parcourue dans l'événement (continue même après changement de roadId)
    if (
      main.eventSubgroupId > 0 &&
      other.eventSubgroupId === main.eventSubgroupId &&
      main.eventDistance > 0 &&
      other.eventDistance > 0
    ) {
      const scale =
        this.eventDistanceScale ?? (main.eventDistance > 100_000 ? 0.01 : 1.0);
      const aheadMeters =
        (other.eventDistance - main.eventDistance) * scale + lagAdvanceMeters;
      return Number((-aheadMeters / avgSpeedMps).toFixed(2));
    }

    const dxMeters = (other.x - main.x) / 100;
    const dyMeters = (other.y - main.y) / 100;
    const dzMeters = (other.altitudeZ - main.altitudeZ) / 100;
    const chord3dMeters = Math.hypot(dxMeters, dyMeters, dzMeters);

    // 3. Sur la même route et dans le même sens : progression roadCompletion + distance sur route
    if (main.roadId === other.roadId && main.reverse === other.reverse) {
      const completionDelta = this.normalizeRoadCompletionDelta(
        other.roadCompletion - main.roadCompletion
      );
      const absCompDelta = Math.abs(completionDelta);
      const roadKey = `${main.courseId}-${main.roadId}`;

      // Affine aussi l'échelle de la route grâce aux coureurs proches (portion quasi rectiligne)
      if (
        chord3dMeters >= 15 &&
        chord3dMeters <= 110 &&
        absCompDelta >= 200 &&
        absCompDelta <= 80_000
      ) {
        const pairScale = chord3dMeters / absCompDelta;
        if (pairScale > 0.0002 && pairScale < 0.2) {
          const prevScale = this.roadMetersPerCompletion.get(roadKey);
          this.roadMetersPerCompletion.set(
            roadKey,
            prevScale !== undefined ? prevScale * 0.85 + pairScale * 0.15 : pairScale
          );
        }
      }

      const roadScale = this.roadMetersPerCompletion.get(roadKey);
      let roadDistMeters = chord3dMeters;
      if (roadScale !== undefined && absCompDelta > 0) {
        const estimatedArc = absCompDelta * roadScale;
        roadDistMeters = Math.max(
          chord3dMeters,
          chord3dMeters > 5 ? Math.min(estimatedArc, chord3dMeters * 4.0) : estimatedArc
        );
      }

      const dirSign = completionDelta >= 0 ? 1 : -1;
      const aheadMeters = dirSign * roadDistMeters + lagAdvanceMeters;
      return Number((-aheadMeters / avgSpeedMps).toFixed(2));
    }

    // 4. Repli spatial (ex: jonction de deux routes dans un événement sans eventDistance)
    let dirSign = -1;
    if (this.prevMainX !== null && this.prevMainY !== null) {
      const moveX = main.x - this.prevMainX;
      const moveY = main.y - this.prevMainY;
      if (moveX !== 0 || moveY !== 0) {
        const dot = moveX * (other.x - main.x) + moveY * (other.y - main.y);
        dirSign = dot >= 0 ? 1 : -1;
      }
    }

    const aheadMeters = dirSign * chord3dMeters + lagAdvanceMeters;
    return Number((-aheadMeters / avgSpeedMps).toFixed(2));
  }

  private upsertWorldRider(
    state: ParsedRiderState,
    now: number,
    riderLeaderGapMs?: number
  ): void {
    if (!this.lastMainState || state.justWatching || state.isNinja) {
      return;
    }

    const existing = this.worldRidersMap.get(state.athleteId);
    if (
      existing &&
      state.worldTime > 0 &&
      existing.state.worldTime > 0 &&
      state.worldTime < existing.state.worldTime
    ) {
      return;
    }

    const cachedProfile = this.auth.getCachedRiderProfile(state.athleteId);
    const weightKg = cachedProfile?.weightKg ?? existing?.weightKg ?? 75;
    const wkg = Number((state.power / Math.max(35, weightKg)).toFixed(2));
    const name =
      cachedProfile?.displayName ?? existing?.name ?? `Coureur #${state.athleteId}`;
    const team = cachedProfile?.team ?? existing?.team ?? 'ZWIFT';

    this.worldRidersMap.set(state.athleteId, {
      athleteId: state.athleteId,
      state,
      name,
      team,
      weightKg,
      power: state.power,
      heartRate: state.heartRate,
      speedKmh: state.speedKmh,
      draftWatts: state.draftWatts,
      wkg,
      gapSeconds: existing?.gapSeconds ?? 0,
      hasComputedGap: existing?.hasComputedGap ?? false,
      leaderGapMs:
        riderLeaderGapMs !== undefined ? riderLeaderGapMs : existing?.leaderGapMs,
      leaderGapUpdatedAtMs:
        riderLeaderGapMs !== undefined ? now : existing?.leaderGapUpdatedAtMs,
      lastSeenMs: now,
    });
  }

  private requestRiderProfilesIfNeeded(athleteIds: number[]): void {
    for (const athleteId of athleteIds) {
      if (this.inFlightProfileCount >= MAX_CONCURRENT_PROFILE_LOOKUPS) {
        break;
      }
      if (this.auth.getCachedRiderProfile(athleteId)) {
        continue;
      }
      this.inFlightProfileCount += 1;
      void this.auth
        .resolveRiderProfile(athleteId)
        .then((resolved) => {
          if (!resolved) return;
          const current = this.worldRidersMap.get(athleteId);
          if (!current) return;
          current.name = resolved.displayName;
          current.team = resolved.team;
          current.weightKg = resolved.weightKg;
          current.wkg = Number(
            (current.power / Math.max(35, resolved.weightKg)).toFixed(2)
          );
        })
        .finally(() => {
          this.inFlightProfileCount = Math.max(0, this.inFlightProfileCount - 1);
        });
    }
  }

  private isRelevantRiderForGroups(
    main: ParsedRiderState,
    candidate: ParsedRiderState
  ): boolean {
    if (candidate.courseId !== main.courseId) {
      return false;
    }
    if (candidate.justWatching || candidate.isNinja) {
      return false;
    }
    if (Boolean(candidate.portal) !== Boolean(main.portal)) {
      return false;
    }

    // Événement actif : uniquement les coureurs du même eventSubgroupId
    if (main.eventSubgroupId > 0) {
      return candidate.eventSubgroupId === main.eventSubgroupId;
    }

    // Sortie libre : même route (roadId) et même sens de circulation (reverse)
    return candidate.roadId === main.roadId && candidate.reverse === main.reverse;
  }

  private buildRouteInfo(
    main: ParsedRiderState,
    sessionStats: TelemetryData['sessionStats'],
    currentSpeedKmh: number
  ): RouteInfo {
    const elapsedTimeSec =
      main.elapsedTimeSec > 0 ? main.elapsedTimeSec : sessionStats.elapsedSec;
    const distanceKm =
      main.distanceMeters > 0
        ? Number((main.distanceMeters / 1000).toFixed(2))
        : sessionStats.distanceKm;
    const elevationGainM =
      main.climbingMeters > 0
        ? Math.round(main.climbingMeters)
        : sessionStats.elevationGainM;

    let eventInfo =
      main.eventSubgroupId > 0
        ? this.auth.getCachedEventSubgroupInfo(main.eventSubgroupId)
        : undefined;
    if (main.eventSubgroupId > 0 && eventInfo === undefined) {
      void this.auth.resolveEventSubgroupInfo(main.eventSubgroupId);
      eventInfo = null;
    }

    const effectiveRouteId = eventInfo?.routeId ?? (main.routeId > 0 ? main.routeId : 0);
    const routeMeta = effectiveRouteId > 0 ? getZwiftRouteMeta(effectiveRouteId) : null;

    let routeName = 'Sortie libre';
    if (eventInfo?.name) {
      routeName = eventInfo.name;
    } else if (routeMeta) {
      routeName = `${routeMeta.world} — ${routeMeta.name}`;
    }

    let totalDistanceKm: number | null = null;
    if (eventInfo?.distanceInMeters && eventInfo.distanceInMeters > 0) {
      totalDistanceKm = Number((eventInfo.distanceInMeters / 1000).toFixed(2));
    } else if (eventInfo?.laps && eventInfo.laps > 0 && routeMeta) {
      totalDistanceKm = Number(
        (routeMeta.leadinKm + eventInfo.laps * routeMeta.distanceKm).toFixed(2)
      );
    } else if (routeMeta) {
      totalDistanceKm = Number((routeMeta.leadinKm + routeMeta.distanceKm).toFixed(2));
    }

    const remainingDistanceKm =
      totalDistanceKm !== null
        ? Math.max(0, Number((totalDistanceKm - distanceKm).toFixed(2)))
        : null;

    let etaSec: number | null = null;
    if (remainingDistanceKm !== null) {
      if (remainingDistanceKm <= 0) {
        etaSec = 0;
      } else {
        const avgSpeedKmh =
          elapsedTimeSec >= 15 && distanceKm > 0.1
            ? (distanceKm / elapsedTimeSec) * 3600
            : 0;
        const effectiveSpeedKmh =
          avgSpeedKmh > 3 && currentSpeedKmh > 3
            ? avgSpeedKmh * 0.65 + currentSpeedKmh * 0.35
            : Math.max(avgSpeedKmh, currentSpeedKmh);
        if (effectiveSpeedKmh > 3) {
          etaSec = Math.round((remainingDistanceKm / effectiveSpeedKmh) * 3600);
        }
      }
    } else if (eventInfo?.durationInSeconds && eventInfo.durationInSeconds > 0) {
      etaSec = Math.max(0, eventInfo.durationInSeconds - elapsedTimeSec);
    }

    return {
      routeName,
      elapsedTimeSec,
      distanceKm,
      totalDistanceKm,
      remainingDistanceKm,
      elevationGainM,
      etaSec,
    };
  }

  private emitCurrentSnapshot(now: number): void {
    if (!this.active || !this.lastMainState) {
      return;
    }
    if (this.status !== 'connected' && this.status !== 'connecting_udp') {
      return;
    }

    const main = this.lastMainState;
    const cachedMain = this.auth.getMainProfile();
    const weightKg = cachedMain?.weightKg ?? this.fallbackSettings.weightKg;
    const ftp = cachedMain?.ftp ?? this.fallbackSettings.ftp;

    const roundedSpeed = Number(this.currentSpeedKmh.toFixed(1));
    const roundedGrade = Number(this.currentGradePercent.toFixed(1));

    // Flux rapide (5 Hz) : moyennes glissantes 3s, 10s et 30s (NP) calculées sur fenêtres temporelles réelles (timestamps)
    const { power3s, power10s, sessionStats, powerHistory } =
      this.metricsEngine.recordTick({
        timestamp: now,
        power: this.currentPower,
        heartRate: this.currentHr,
        ftp,
        speedKmh: roundedSpeed,
        gradePercent: roundedGrade,
        rawDistanceMeters: main.distanceMeters,
        rawClimbingMeters: main.climbingMeters,
      });

    const wkg = Number((power3s / Math.max(35, weightKg)).toFixed(2));
    const powerZone = computePowerZone(power3s, ftp);

    // Flux lent (1 Hz) : purge, tri nearbyRiders et clustering pelotons mis en cache entre deux ticks
    if (
      this.lastSlowComputeMs === 0 ||
      now - this.lastSlowComputeMs >= SLOW_CLUSTER_INTERVAL_MS
    ) {
      this.lastSlowComputeMs = now;

      // 1. Purge à 25 secondes pour conserver les coureurs éloignés dont l'UDP arrive moins souvent
      for (const [riderId, rider] of this.worldRidersMap.entries()) {
        if (now - rider.lastSeenMs > RIDER_STALE_TIMEOUT_MS) {
          this.worldRidersMap.delete(riderId);
          continue;
        }
        const cachedProfile = this.auth.getCachedRiderProfile(riderId);
        if (cachedProfile) {
          rider.name = cachedProfile.displayName;
          rider.team = cachedProfile.team;
          rider.weightKg = cachedProfile.weightKg;
          rider.wkg = Number(
            (rider.power / Math.max(35, cachedProfile.weightKg)).toFixed(2)
          );
        }
      }

      // 2. Filtre tous les coureurs pertinents (événement ou même route/sens) SANS tronquer à 10
      const relevantRiders: TrackedWorldRider[] = [];
      for (const rider of this.worldRidersMap.values()) {
        if (!this.isRelevantRiderForGroups(main, rider.state)) {
          continue;
        }
        const rawGap = this.computeRiderGapSeconds(main, rider, now);
        rider.gapSeconds = rider.hasComputedGap
          ? Number((rider.gapSeconds * 0.35 + rawGap * 0.65).toFixed(2))
          : rawGap;
        rider.hasComputedGap = true;
        relevantRiders.push(rider);
      }

      // 3. Découpage .slice(0, 10) UNIQUEMENT pour nearbyRiders (NearbyWidget)
      const closestNearby = [...relevantRiders]
        .sort((a, b) => Math.abs(a.gapSeconds) - Math.abs(b.gapSeconds))
        .slice(0, MAX_NEARBY_RIDERS);

      this.cachedNearbyRiders = closestNearby
        .sort((a, b) => a.gapSeconds - b.gapSeconds)
        .map((r) => ({
          id: String(r.athleteId),
          name: r.name,
          team: r.team,
          gap: Number(r.gapSeconds.toFixed(1)),
          wkg: r.wkg,
          power: r.power,
          heartRate: r.heartRate,
          speed: Number(r.speedKmh.toFixed(1)),
          draft: r.draftWatts,
          x: Number((r.state.x / 100).toFixed(2)),
          y: Number((r.state.y / 100).toFixed(2)),
        }));

      // 4. Calcul des groupes façon Sauce sur TOUS les coureurs filtrés (seuil <= 2.0s, 5 groupes max autour du joueur)
      this.cachedGroups = computeGroups(
        {
          name: cachedMain?.name ?? 'YOU',
          power: power3s,
          wkg,
          speedKmh: roundedSpeed,
        },
        relevantRiders.map((r) => ({
          id: String(r.athleteId),
          name: r.name,
          gapSeconds: r.gapSeconds,
          power: r.power,
          speedKmh: r.speedKmh,
          wkg: r.wkg,
        }))
      );

      // Résolution prioritaire des profils pour les 10 coureurs proches + les coureurs isolés (initiales des bulles solo)
      const soloGroupRiderIds = this.cachedGroups
        .filter((g) => g.size === 1 && !g.isPlayerGroup && g.id.startsWith('group-solo-'))
        .map((g) => Number(g.id.replace('group-solo-', '')))
        .filter((id) => Number.isFinite(id) && id > 0);

      this.requestRiderProfilesIfNeeded([
        ...closestNearby.map((r) => r.athleteId),
        ...soloGroupRiderIds,
      ]);
    }

    const nearbyRiders = this.cachedNearbyRiders;
    const groups = this.cachedGroups;

    const { draftWatts, draftPercent } = computeDraftMetrics({
      rawDraftWatts: this.currentDraftWatts,
      speedKmh: roundedSpeed,
      nearbyRiders,
    });

    const routeInfo = this.buildRouteInfo(main, sessionStats, roundedSpeed);

    const snapshot: TelemetryData = {
      timestamp: now,
      power: this.currentPower,
      power3s,
      power10s,
      wkg,
      weightKg,
      ftp,
      powerZone,
      powerSmoothing: this.powerSmoothing,
      heartRate: this.currentHr,
      cadence: this.currentCadence,
      speed: roundedSpeed,
      grade: roundedGrade,
      worldId: courseIdToWorldId(main.courseId),
      roadId: main.roadId,
      x: Number((main.x / 100).toFixed(2)),
      y: Number((main.y / 100).toFixed(2)),
      altitude: Number((main.altitudeZ / 100).toFixed(1)),
      heading: Number(this.currentHeadingRad.toFixed(4)),
      // Profil extrait de roads.json côté renderer ; la position curviligne y est projetée (x, y, altitude)
      elevation: {
        source: 'road',
        reverse: main.reverse,
        distanceM: null,
        lengthM: null,
      },
      draft: draftWatts,
      draftWatts,
      draftPercent,
      nearbyRiders,
      groups,
      sessionStats,
      routeInfo,
      powerHistory,
    };

    this.latestTelemetry = snapshot;
    for (const listener of this.telemetryListeners) {
      listener(snapshot);
    }
  }
}
