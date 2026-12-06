import { app, globalShortcut, ipcMain } from 'electron';
import {
  IPC_CHANNELS,
  type ElevationSettings,
  type LadderSettings,
  type ManualMainProfileInput,
  type MiniMapSettings,
  type MonitorLoginPayload,
  type PowerGraphSettings,
  type PowerSmoothing,
  type SimulatorSettings,
  type TelemetrySource,
  type WidgetBounds,
  type WidgetId,
  type WidgetOptions,
} from '../shared/types';
import { WindowManager } from './WindowManager';
import { TelemetryWebSocketServer } from './WebSocketServer';
import { HttpWidgetServer } from './HttpWidgetServer';
import { TelemetryManager } from './telemetry/TelemetryManager';
import { WindowsMediaService } from './media/WindowsMediaService';

let windowManager: WindowManager | null = null;
let telemetryManager: TelemetryManager | null = null;
let mediaService: WindowsMediaService | null = null;
let wsServer: TelemetryWebSocketServer | null = null;
let httpWidgetServer: HttpWidgetServer | null = null;

// Désactive le bridage Chromium/Electron des fenêtres d'arrière-plan (overlays non focalisés pendant Zwift + OBS)
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');

function registerIpcHandlers(
  manager: WindowManager,
  telemetry: TelemetryManager
): void {
  ipcMain.handle(IPC_CHANNELS.GET_STATE, () => manager.getState());

  ipcMain.handle(IPC_CHANNELS.TOGGLE_LOCK, () => manager.toggleLock());

  ipcMain.handle(IPC_CHANNELS.SET_LOCK, (_event, locked: boolean) =>
    manager.setLock(Boolean(locked))
  );

  ipcMain.handle(IPC_CHANNELS.SET_LOCK_SHORTCUT, (_event, accelerator: string) =>
    manager.registerGlobalLockShortcut(String(accelerator ?? 'CommandOrControl+Shift+L'))
  );

  ipcMain.handle(
    IPC_CHANNELS.SET_POWER_SMOOTHING,
    (_event, smoothing: PowerSmoothing) => {
      const normalized: PowerSmoothing = smoothing === '1s' ? '1s' : '3s';
      telemetry.setPowerSmoothing(normalized);
      return manager.savePowerSmoothing(normalized);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SET_WIDGET_VISIBLE,
    (_event, id: WidgetId, visible: boolean) =>
      manager.setWidgetVisible(id, Boolean(visible))
  );

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_WIDGET_BOUNDS,
    (_event, id: WidgetId, bounds: WidgetBounds) =>
      manager.updateWidgetBounds(id, bounds ?? {})
  );

  ipcMain.handle(
    IPC_CHANNELS.RESET_WIDGET_CONFIG,
    (_event, id: WidgetId) => manager.resetWidgetConfig(id)
  );

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_WIDGET_OPTIONS,
    (_event, id: WidgetId, options: WidgetOptions) =>
      manager.updateWidgetOptions(id, options ?? {})
  );

  ipcMain.handle(IPC_CHANNELS.RESET_WIDGETS, () => manager.resetWidgets());

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_SIMULATOR,
    (_event, partialSettings: Partial<SimulatorSettings>) => {
      const updated = telemetry.updateSettings(partialSettings);
      return manager.saveSimulatorSettings(updated);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_POWER_GRAPH_SETTINGS,
    (_event, partialPowerGraph: Partial<PowerGraphSettings>) =>
      manager.updatePowerGraphSettings(partialPowerGraph ?? {})
  );

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_MINIMAP_SETTINGS,
    (_event, partialMiniMap: Partial<MiniMapSettings>) =>
      manager.updateMiniMapSettings(partialMiniMap ?? {})
  );

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_ELEVATION_SETTINGS,
    (_event, partialElevation: Partial<ElevationSettings>) =>
      manager.updateElevationSettings(partialElevation ?? {})
  );

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_LADDER_SETTINGS,
    (_event, partialLadder: Partial<LadderSettings>) =>
      manager.updateLadderSettings(partialLadder ?? {})
  );

  ipcMain.handle(IPC_CHANNELS.RESET_SESSION, () => {
    telemetry.resetSession();
  });

  ipcMain.handle(
    IPC_CHANNELS.SET_TELEMETRY_SOURCE,
    (_event, source: TelemetrySource) => {
      const normalized: TelemetrySource = source === 'zwift' ? 'zwift' : 'mock';
      telemetry.setSource(normalized);
      return manager.saveTelemetrySource(normalized);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ZWIFT_SYNC_MAIN_ONCE,
    async (_event, email: string, password: string) => {
      await telemetry.syncMainProfileOnce(String(email ?? ''), String(password ?? ''));
      manager.broadcastState();
      return manager.getState();
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ZWIFT_SAVE_MAIN_MANUAL,
    async (_event, input: ManualMainProfileInput) => {
      await telemetry.saveMainProfileManual({
        riderId: Number(input?.riderId ?? 0),
        name: String(input?.name ?? ''),
        weightKg: Number(input?.weightKg ?? 80),
        ftp: Number(input?.ftp ?? 250),
      });
      manager.broadcastState();
      return manager.getState();
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ZWIFT_LOGIN_MONITOR,
    async (_event, payload: MonitorLoginPayload) => {
      manager.saveTelemetrySource('zwift');
      await telemetry.loginMonitor({
        email: String(payload?.email ?? ''),
        password: String(payload?.password ?? ''),
      });
      manager.broadcastState();
      return manager.getState();
    }
  );

  ipcMain.handle(IPC_CHANNELS.ZWIFT_RECONNECT_MONITOR, async () => {
    manager.saveTelemetrySource('zwift');
    await telemetry.reconnectSavedMonitor();
    manager.broadcastState();
    return manager.getState();
  });

  ipcMain.handle(IPC_CHANNELS.ZWIFT_DISCONNECT_MONITOR, async () => {
    await telemetry.disconnectMonitor();
    manager.broadcastState();
    return manager.getState();
  });

  ipcMain.handle(IPC_CHANNELS.ZWIFT_CLEAR_MONITOR_CREDENTIALS, async () => {
    await telemetry.clearMonitorCredentials();
    manager.broadcastState();
    return manager.getState();
  });

  ipcMain.handle(IPC_CHANNELS.OPEN_CONTROL_PANEL, () => {
    manager.openControlPanel();
  });
}

void app.whenReady().then(() => {
  windowManager = new WindowManager();

  telemetryManager = new TelemetryManager({
    initialSource: windowManager.getTelemetrySource(),
    initialPowerSmoothing: windowManager.getPowerSmoothing(),
    initialSimulatorSettings: windowManager.getSimulatorSettings(),
    persistence: windowManager.getZwiftPersistenceAdapter(),
  });

  windowManager.setZwiftStateGetter(() => telemetryManager!.getZwiftStatus());
  telemetryManager.onZwiftStatusChange(() => {
    windowManager?.broadcastState();
  });

  mediaService = new WindowsMediaService();
  wsServer = new TelemetryWebSocketServer(telemetryManager, mediaService);
  httpWidgetServer = new HttpWidgetServer({
    getPublicObsConfig: () => {
      const current = windowManager?.getState();
      if (!current) return null;
      const widgetOptions = Object.fromEntries(
        (Object.keys(current.widgets) as WidgetId[]).map((id) => [
          id,
          current.widgets[id].options ?? {},
        ])
      ) as Record<WidgetId, WidgetOptions>;
      return {
        locked: true,
        powerSmoothing: current.powerSmoothing,
        powerGraph: current.powerGraph,
        minimap: current.minimap,
        elevation: current.elevation,
        ladder: current.ladder,
        simulator: current.simulator,
        telemetrySource: current.telemetrySource,
        mainProfile: current.zwift.mainProfile,
        widgetOptions,
      };
    },
  });

  registerIpcHandlers(windowManager, telemetryManager);

  telemetryManager.start();
  mediaService.start();
  wsServer.start();
  httpWidgetServer.start();

  windowManager.openControlPanel();
  windowManager.syncInitialWidgets();
  windowManager.registerGlobalLockShortcut();
});

app.on('before-quit', () => {
  windowManager?.markQuitting();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  httpWidgetServer?.stop();
  wsServer?.stop();
  mediaService?.stop();
  telemetryManager?.dispose();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
