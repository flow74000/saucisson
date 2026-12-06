import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_WIDGET_CONFIGS,
  type ElevationSettings,
  type LadderSettings,
  type MainRiderProfile,
  type ManualMainProfileInput,
  type MiniMapSettings,
  type MonitorLoginPayload,
  type OverlayAppState,
  type PowerGraphSettings,
  type PowerSmoothing,
  type SimulatorSettings,
  type TelemetrySource,
  type WidgetBounds,
  type WidgetConfig,
  type WidgetId,
  type WidgetOptions,
} from '../../shared/types';

export function isObsMode(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (!window.overlayApi) {
    return true;
  }
  const searchParams = new URLSearchParams(window.location.search);
  if (searchParams.get('obs') === '1') {
    return true;
  }
  const hashQuery = window.location.hash.split('?')[1] ?? '';
  if (hashQuery && new URLSearchParams(hashQuery).get('obs') === '1') {
    return true;
  }
  return false;
}

const OBS_DEFAULT_STATE: OverlayAppState = {
  locked: true,
  lockShortcut: '',
  shortcutFallbackNotice: null,
  powerSmoothing: '3s',
  powerGraph: {
    windowMinutes: 10,
    showHeartRate: true,
  },
  minimap: {
    orientation: 'heading-up',
    zoom: 'medium',
    showMapBackground: false,
    showElevationProfile: true,
  },
  elevation: {
    behindMeters: 200,
    aheadMeters: 1500,
  },
  widgets: Object.fromEntries(
    (Object.keys(DEFAULT_WIDGET_CONFIGS) as WidgetId[]).map((id) => [
      id,
      {
        ...DEFAULT_WIDGET_CONFIGS[id],
        x: 0,
        y: 0,
        visible: true,
        options: { ...(DEFAULT_WIDGET_CONFIGS[id].options ?? {}) },
      },
    ])
  ) as Record<WidgetId, WidgetConfig>,
  simulator: {
    weightKg: 80,
    ftp: 280,
    intensity: 'endurance',
  },
  ladder: {
    scoringMode: 'live',
    myTeamName: 'Saucisson RC',
    myTeamBadge: 'SAUC',
    myTeamRiders: '',
    opponentTeamName: 'Cloud9 Spark',
    opponentTeamBadge: 'C9S',
    opponentTeamRiders: '',
    teamNameMaxLength: 15,
    showUnassignedNearby: true,
  },
  telemetrySource: 'mock',
  zwift: {
    status: 'disconnected',
    lastError: null,
    syncingMainProfile: false,
    mainProfile: null,
    monitorRiderId: null,
    savedMonitorEmail: null,
    hasSavedMonitorCredentials: false,
    udpServerInfo: null,
  },
};

interface PublicObsConfigResponse {
  powerSmoothing?: PowerSmoothing;
  powerGraph?: PowerGraphSettings;
  minimap?: MiniMapSettings;
  elevation?: ElevationSettings;
  ladder?: LadderSettings;
  simulator?: SimulatorSettings;
  telemetrySource?: TelemetrySource;
  mainProfile?: MainRiderProfile | null;
  widgetOptions?: Partial<Record<WidgetId, WidgetOptions>>;
}

export interface UseOverlayControlResult {
  state: OverlayAppState | null;
  obsMode: boolean;
  toggleLock: () => Promise<void>;
  setLock: (locked: boolean) => Promise<void>;
  setLockShortcut: (accelerator: string) => Promise<void>;
  setPowerSmoothing: (smoothing: PowerSmoothing) => Promise<void>;
  setWidgetVisible: (id: WidgetId, visible: boolean) => Promise<void>;
  updateWidgetBounds: (id: WidgetId, bounds: WidgetBounds) => Promise<void>;
  resetWidgetConfig: (id: WidgetId) => Promise<void>;
  updateWidgetOptions: (id: WidgetId, options: WidgetOptions) => Promise<void>;
  resetWidgets: () => Promise<void>;
  updateSimulator: (settings: Partial<SimulatorSettings>) => Promise<void>;
  updatePowerGraphSettings: (settings: Partial<PowerGraphSettings>) => Promise<void>;
  updateMiniMapSettings: (settings: Partial<MiniMapSettings>) => Promise<void>;
  updateElevationSettings: (settings: Partial<ElevationSettings>) => Promise<void>;
  updateLadderSettings: (settings: Partial<LadderSettings>) => Promise<void>;
  resetSession: () => Promise<void>;
  setTelemetrySource: (source: TelemetrySource) => Promise<void>;
  syncMainProfileOnce: (email: string, password: string) => Promise<OverlayAppState | null>;
  saveMainProfileManual: (profile: ManualMainProfileInput) => Promise<OverlayAppState | null>;
  loginMonitor: (payload: MonitorLoginPayload) => Promise<void>;
  reconnectSavedMonitor: () => Promise<void>;
  disconnectMonitor: () => Promise<void>;
  clearMonitorCredentials: () => Promise<void>;
}

export function useOverlayControl(): UseOverlayControlResult {
  const obsMode = isObsMode();
  const [state, setState] = useState<OverlayAppState | null>(() =>
    obsMode ? OBS_DEFAULT_STATE : null
  );

  useEffect(() => {
    let active = true;

    if (obsMode || !window.overlayApi) {
      const syncObsPublicConfig = async (): Promise<void> => {
        try {
          const resp = await fetch('/api/obs-config', { cache: 'no-store' });
          if (!resp.ok || !active) return;
          const pub = (await resp.json()) as PublicObsConfigResponse | null;
          if (!pub || !active) return;
          setState((prev) => {
            const base = prev ?? OBS_DEFAULT_STATE;
            const nextWidgets = { ...base.widgets };
            if (pub.widgetOptions) {
              (Object.keys(nextWidgets) as WidgetId[]).forEach((id) => {
                const incoming = pub.widgetOptions?.[id];
                if (incoming) {
                  nextWidgets[id] = {
                    ...nextWidgets[id],
                    options: {
                      ...(nextWidgets[id].options ?? {}),
                      ...incoming,
                    },
                  };
                }
              });
            }
            return {
              ...base,
              locked: true,
              powerSmoothing: pub.powerSmoothing ?? base.powerSmoothing,
              powerGraph: pub.powerGraph ?? base.powerGraph,
              minimap: pub.minimap ?? base.minimap,
              elevation: pub.elevation ?? base.elevation,
              ladder: pub.ladder ?? base.ladder,
              simulator: pub.simulator ?? base.simulator,
              telemetrySource: pub.telemetrySource ?? base.telemetrySource,
              widgets: nextWidgets,
              zwift: {
                ...base.zwift,
                mainProfile:
                  pub.mainProfile !== undefined ? pub.mainProfile : base.zwift.mainProfile,
              },
            };
          });
        } catch {
          // Silencieux dans OBS
        }
      };

      void syncObsPublicConfig();
      const pollId = window.setInterval(() => {
        void syncObsPublicConfig();
      }, 3000);

      return () => {
        active = false;
        window.clearInterval(pollId);
      };
    }

    const api = window.overlayApi;
    void api.getState().then((initialState) => {
      if (active) {
        setState(initialState);
      }
    });

    const unsubscribe = api.onStateUpdated((nextState) => {
      if (active) {
        setState(nextState);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [obsMode]);

  const toggleLock = useCallback(async () => {
    if (obsMode || !window.overlayApi) return;
    const updated = await window.overlayApi.toggleLock();
    setState(updated);
  }, [obsMode]);

  const setLock = useCallback(async (locked: boolean) => {
    if (obsMode || !window.overlayApi) return;
    const updated = await window.overlayApi.setLock(locked);
    setState(updated);
  }, [obsMode]);

  const setLockShortcut = useCallback(
    async (accelerator: string) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.setLockShortcut(accelerator);
      setState(updated);
    },
    [obsMode]
  );

  const setPowerSmoothing = useCallback(
    async (smoothing: PowerSmoothing) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.setPowerSmoothing(smoothing);
      setState(updated);
    },
    [obsMode]
  );

  const setWidgetVisible = useCallback(
    async (id: WidgetId, visible: boolean) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.setWidgetVisible(id, visible);
      setState(updated);
    },
    [obsMode]
  );

  const updateWidgetBounds = useCallback(
    async (id: WidgetId, bounds: WidgetBounds) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.updateWidgetBounds(id, bounds);
      setState(updated);
    },
    [obsMode]
  );

  const resetWidgetConfig = useCallback(
    async (id: WidgetId) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.resetWidgetConfig(id);
      setState(updated);
    },
    [obsMode]
  );

  const updateWidgetOptions = useCallback(
    async (id: WidgetId, options: WidgetOptions) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.updateWidgetOptions(id, options);
      setState(updated);
    },
    [obsMode]
  );

  const resetWidgets = useCallback(async () => {
    if (obsMode || !window.overlayApi) return;
    const updated = await window.overlayApi.resetWidgets();
    setState(updated);
  }, [obsMode]);

  const updateSimulator = useCallback(
    async (settings: Partial<SimulatorSettings>) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.updateSimulator(settings);
      setState(updated);
    },
    [obsMode]
  );

  const updatePowerGraphSettings = useCallback(
    async (settings: Partial<PowerGraphSettings>) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.updatePowerGraphSettings(settings);
      setState(updated);
    },
    [obsMode]
  );

  const updateMiniMapSettings = useCallback(
    async (settings: Partial<MiniMapSettings>) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.updateMiniMapSettings(settings);
      setState(updated);
    },
    [obsMode]
  );

  const updateElevationSettings = useCallback(
    async (settings: Partial<ElevationSettings>) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.updateElevationSettings(settings);
      setState(updated);
    },
    [obsMode]
  );

  const updateLadderSettings = useCallback(
    async (settings: Partial<LadderSettings>) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.updateLadderSettings(settings);
      setState(updated);
    },
    [obsMode]
  );

  const resetSession = useCallback(async () => {
    if (obsMode || !window.overlayApi) return;
    await window.overlayApi.resetSession();
  }, [obsMode]);

  const setTelemetrySource = useCallback(
    async (source: TelemetrySource) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.setTelemetrySource(source);
      setState(updated);
    },
    [obsMode]
  );

  const syncMainProfileOnce = useCallback(
    async (email: string, password: string): Promise<OverlayAppState | null> => {
      if (obsMode || !window.overlayApi) return null;
      const updated = await window.overlayApi.syncMainProfileOnce(email, password);
      setState(updated);
      return updated;
    },
    [obsMode]
  );

  const saveMainProfileManual = useCallback(
    async (profile: ManualMainProfileInput): Promise<OverlayAppState | null> => {
      if (obsMode || !window.overlayApi) return null;
      const updated = await window.overlayApi.saveMainProfileManual(profile);
      setState(updated);
      return updated;
    },
    [obsMode]
  );

  const loginMonitor = useCallback(
    async (payload: MonitorLoginPayload) => {
      if (obsMode || !window.overlayApi) return;
      const updated = await window.overlayApi.loginMonitor(payload);
      setState(updated);
    },
    [obsMode]
  );

  const reconnectSavedMonitor = useCallback(async () => {
    if (obsMode || !window.overlayApi) return;
    const updated = await window.overlayApi.reconnectSavedMonitor();
    setState(updated);
  }, [obsMode]);

  const disconnectMonitor = useCallback(async () => {
    if (obsMode || !window.overlayApi) return;
    const updated = await window.overlayApi.disconnectMonitor();
    setState(updated);
  }, [obsMode]);

  const clearMonitorCredentials = useCallback(async () => {
    if (obsMode || !window.overlayApi) return;
    const updated = await window.overlayApi.clearMonitorCredentials();
    setState(updated);
  }, [obsMode]);

  return {
    state,
    obsMode,
    toggleLock,
    setLock,
    setLockShortcut,
    setPowerSmoothing,
    setWidgetVisible,
    updateWidgetBounds,
    resetWidgetConfig,
    updateWidgetOptions,
    resetWidgets,
    updateSimulator,
    updatePowerGraphSettings,
    updateMiniMapSettings,
    updateElevationSettings,
    updateLadderSettings,
    resetSession,
    setTelemetrySource,
    syncMainProfileOnce,
    saveMainProfileManual,
    loginMonitor,
    reconnectSavedMonitor,
    disconnectMonitor,
    clearMonitorCredentials,
  };
}
