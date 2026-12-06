import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  type ElevationSettings,
  type LadderSettings,
  type ManualMainProfileInput,
  type MiniMapSettings,
  type MonitorLoginPayload,
  type OverlayApi,
  type OverlayAppState,
  type PowerGraphSettings,
  type PowerSmoothing,
  type SimulatorSettings,
  type TelemetrySource,
  type WidgetBounds,
  type WidgetId,
  type WidgetOptions,
} from '../shared/types';

const overlayApi: OverlayApi = {
  getState: (): Promise<OverlayAppState> => ipcRenderer.invoke(IPC_CHANNELS.GET_STATE),
  toggleLock: (): Promise<OverlayAppState> => ipcRenderer.invoke(IPC_CHANNELS.TOGGLE_LOCK),
  setLock: (locked: boolean): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_LOCK, locked),
  setLockShortcut: (accelerator: string): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_LOCK_SHORTCUT, accelerator),
  setPowerSmoothing: (smoothing: PowerSmoothing): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_POWER_SMOOTHING, smoothing),
  setWidgetVisible: (id: WidgetId, visible: boolean): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_WIDGET_VISIBLE, id, visible),
  updateWidgetBounds: (
    id: WidgetId,
    bounds: WidgetBounds
  ): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_WIDGET_BOUNDS, id, bounds),
  resetWidgetConfig: (id: WidgetId): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.RESET_WIDGET_CONFIG, id),
  updateWidgetOptions: (
    id: WidgetId,
    options: WidgetOptions
  ): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_WIDGET_OPTIONS, id, options),
  resetWidgets: (): Promise<OverlayAppState> => ipcRenderer.invoke(IPC_CHANNELS.RESET_WIDGETS),
  updateSimulator: (settings: Partial<SimulatorSettings>): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SIMULATOR, settings),
  updatePowerGraphSettings: (
    settings: Partial<PowerGraphSettings>
  ): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_POWER_GRAPH_SETTINGS, settings),
  updateMiniMapSettings: (
    settings: Partial<MiniMapSettings>
  ): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_MINIMAP_SETTINGS, settings),
  updateElevationSettings: (
    settings: Partial<ElevationSettings>
  ): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_ELEVATION_SETTINGS, settings),
  updateLadderSettings: (settings: Partial<LadderSettings>): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_LADDER_SETTINGS, settings),
  resetSession: (): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.RESET_SESSION),
  setTelemetrySource: (source: TelemetrySource): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_TELEMETRY_SOURCE, source),
  syncMainProfileOnce: (email: string, password: string): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.ZWIFT_SYNC_MAIN_ONCE, email, password),
  saveMainProfileManual: (profile: ManualMainProfileInput): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.ZWIFT_SAVE_MAIN_MANUAL, profile),
  loginMonitor: (payload: MonitorLoginPayload): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.ZWIFT_LOGIN_MONITOR, payload),
  reconnectSavedMonitor: (): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.ZWIFT_RECONNECT_MONITOR),
  disconnectMonitor: (): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.ZWIFT_DISCONNECT_MONITOR),
  clearMonitorCredentials: (): Promise<OverlayAppState> =>
    ipcRenderer.invoke(IPC_CHANNELS.ZWIFT_CLEAR_MONITOR_CREDENTIALS),
  openControlPanel: (): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_CONTROL_PANEL),
  onStateUpdated: (callback: (state: OverlayAppState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: OverlayAppState): void => {
      callback(state);
    };
    ipcRenderer.on(IPC_CHANNELS.STATE_UPDATED, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.STATE_UPDATED, listener);
    };
  },
};

contextBridge.exposeInMainWorld('overlayApi', overlayApi);
