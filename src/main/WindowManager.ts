import { app, BrowserWindow, globalShortcut, screen } from 'electron';
import { join } from 'path';
import Store from 'electron-store';
import {
  DEFAULT_WIDGET_CONFIGS,
  IPC_CHANNELS,
  type ElevationAheadMeters,
  type ElevationSettings,
  type LadderSettings,
  type MainRiderProfile,
  type MiniMapOrientation,
  type MiniMapSettings,
  type MiniMapZoom,
  type OverlayAppState,
  type PowerGraphSettings,
  type PowerGraphWindowMinutes,
  type PowerSmoothing,
  type SimulatorSettings,
  type TelemetrySource,
  type WidgetBounds,
  type WidgetConfig,
  type WidgetId,
  type WidgetOptions,
  type ZwiftStatusState,
} from '../shared/types';
import type { ZwiftPersistenceAdapter } from './telemetry/zwift/ZwiftAuth';

const DEFAULT_LOCK_SHORTCUT = 'CommandOrControl+Shift+L';
const FALLBACK_SHORTCUTS = [
  'CommandOrControl+Alt+L',
  'CommandOrControl+Shift+U',
  'CommandOrControl+Shift+O',
  'F9',
];

function formatAcceleratorLabel(accel: string): string {
  return accel.replace('CommandOrControl', 'Ctrl').replace(/\+/g, ' + ');
}

interface StoreSchema {
  locked: boolean;
  preferredShortcut: string;
  powerSmoothing: PowerSmoothing;
  powerGraph: PowerGraphSettings;
  minimap: MiniMapSettings;
  elevation: ElevationSettings;
  widgets: Record<WidgetId, WidgetConfig>;
  simulator: SimulatorSettings;
  ladder: LadderSettings;
  telemetrySource: TelemetrySource;
  mainProfile: MainRiderProfile | null;
  zwiftEncryptedAuth: string | null;
}

const ElectronStore =
  (Store as unknown as { default?: typeof Store }).default ?? Store;

const MIN_SIZE_BY_WIDGET: Record<WidgetId, { w: number; h: number }> = {
  power: { w: 360, h: 76 },
  'route-info': { w: 300, h: 58 },
  music: { w: 220, h: 56 },
  'power-graph': { w: 320, h: 64 },
  nearby: { w: 230, h: 190 },
  groups: { w: 260, h: 170 },
  ladder: { w: 265, h: 290 },
  minimap: { w: 150, h: 150 },
  elevation: { w: 240, h: 70 },
};

function createDefaultWidgets(): Record<WidgetId, WidgetConfig> {
  let workAreaX = 60;
  let workAreaY = 60;
  let workAreaWidth = 1440;
  let workAreaHeight = 900;

  try {
    if (app.isReady()) {
      const primary = screen.getPrimaryDisplay().workArea;
      workAreaX = primary.x;
      workAreaY = primary.y;
      workAreaWidth = primary.width;
      workAreaHeight = primary.height;
    }
  } catch {
    // Fallback sur les coordonnées par défaut avant app.whenReady()
  }

  return {
    power: {
      ...DEFAULT_WIDGET_CONFIGS.power,
      x: workAreaX + 36,
      y: workAreaY + 36,
      options: { ...(DEFAULT_WIDGET_CONFIGS.power.options ?? {}) },
    },
    'route-info': {
      ...DEFAULT_WIDGET_CONFIGS['route-info'],
      x: workAreaX + 36,
      y: workAreaY + 148,
      options: { ...(DEFAULT_WIDGET_CONFIGS['route-info'].options ?? {}) },
    },
    music: {
      ...DEFAULT_WIDGET_CONFIGS.music,
      x: workAreaX + 36,
      y: workAreaY + 232,
      options: { ...(DEFAULT_WIDGET_CONFIGS.music.options ?? {}) },
    },
    'power-graph': {
      ...DEFAULT_WIDGET_CONFIGS['power-graph'],
      x: workAreaX + Math.max(24, Math.round((workAreaWidth - 900) / 2)),
      y: workAreaY + Math.max(200, workAreaHeight - 126),
      options: { ...(DEFAULT_WIDGET_CONFIGS['power-graph'].options ?? {}) },
    },
    nearby: {
      ...DEFAULT_WIDGET_CONFIGS.nearby,
      x: workAreaX + Math.max(420, workAreaWidth - 360),
      y: workAreaY + 36,
      options: { ...(DEFAULT_WIDGET_CONFIGS.nearby.options ?? {}) },
    },
    groups: {
      ...DEFAULT_WIDGET_CONFIGS.groups,
      x: workAreaX + Math.max(420, workAreaWidth - 400),
      y: workAreaY + 428,
      options: { ...(DEFAULT_WIDGET_CONFIGS.groups.options ?? {}) },
    },
    ladder: {
      ...DEFAULT_WIDGET_CONFIGS.ladder,
      x: workAreaX + 36,
      y: workAreaY + 398,
      options: { ...(DEFAULT_WIDGET_CONFIGS.ladder.options ?? {}) },
    },
    minimap: {
      ...DEFAULT_WIDGET_CONFIGS.minimap,
      x: workAreaX + Math.max(360, workAreaWidth - 620),
      y: workAreaY + 36,
      options: { ...(DEFAULT_WIDGET_CONFIGS.minimap.options ?? {}) },
    },
    elevation: {
      ...DEFAULT_WIDGET_CONFIGS.elevation,
      x: workAreaX + Math.max(360, workAreaWidth - 620) - 180,
      y: workAreaY + Math.max(200, workAreaHeight - 250),
      options: { ...(DEFAULT_WIDGET_CONFIGS.elevation.options ?? {}) },
    },
  };
}

const DEFAULT_SIMULATOR: SimulatorSettings = {
  weightKg: 80,
  ftp: 280,
  intensity: 'endurance',
};

const DEFAULT_POWER_GRAPH_SETTINGS: PowerGraphSettings = {
  windowMinutes: 10,
  showHeartRate: true,
};

const DEFAULT_MINIMAP_SETTINGS: MiniMapSettings = {
  orientation: 'heading-up',
  zoom: 'medium',
  showMapBackground: false,
  showElevationProfile: true,
};

const DEFAULT_ELEVATION_SETTINGS: ElevationSettings = {
  behindMeters: 200,
  aheadMeters: 1500,
};

function normalizeAheadMeters(raw: unknown, fallback: ElevationAheadMeters): ElevationAheadMeters {
  const v = Number(raw);
  return v === 1000 || v === 1500 || v === 2000 ? v : fallback;
}

const DEFAULT_LADDER_SETTINGS: LadderSettings = {
  scoringMode: 'live',
  myTeamName: 'Saucisson RC',
  myTeamBadge: 'SAUC',
  myTeamRiders: '',
  opponentTeamName: 'Cloud9 Spark',
  opponentTeamBadge: 'C9S',
  opponentTeamRiders: '',
  teamNameMaxLength: 15,
  showUnassignedNearby: true,
};

const DEFAULT_ZWIFT_STATUS: ZwiftStatusState = {
  status: 'disconnected',
  lastError: null,
  syncingMainProfile: false,
  mainProfile: null,
  monitorRiderId: null,
  savedMonitorEmail: null,
  hasSavedMonitorCredentials: false,
  udpServerInfo: null,
};

export class WindowManager {
  private store: Store<StoreSchema>;
  private controlWindow: BrowserWindow | null = null;
  private widgetWindows = new Map<WidgetId, BrowserWindow>();
  private boundsSaveTimers = new Map<WidgetId, NodeJS.Timeout>();
  private zwiftStateGetter: (() => ZwiftStatusState) | null = null;
  private activeLockShortcut: string = DEFAULT_LOCK_SHORTCUT;
  private shortcutFallbackNotice: string | null = null;
  private isQuitting = false;

  constructor() {
    this.store = new ElectronStore<StoreSchema>({
      name: 'saucisson-overlay-config',
      defaults: {
        locked: false,
        preferredShortcut: DEFAULT_LOCK_SHORTCUT,
        powerSmoothing: '3s',
        powerGraph: DEFAULT_POWER_GRAPH_SETTINGS,
        minimap: DEFAULT_MINIMAP_SETTINGS,
        elevation: DEFAULT_ELEVATION_SETTINGS,
        widgets: createDefaultWidgets(),
        simulator: DEFAULT_SIMULATOR,
        ladder: DEFAULT_LADDER_SETTINGS,
        telemetrySource: 'mock',
        mainProfile: null,
        zwiftEncryptedAuth: null,
      },
    });
    this.activeLockShortcut = this.store.get('preferredShortcut', DEFAULT_LOCK_SHORTCUT);
    // Garantit la fusion des nouveaux widgets (ex: 'ladder') si un fichier electron-store existait déjà
    this.store.set('widgets', this.getMergedWidgets());
  }

  private getMergedWidgets(): Record<WidgetId, WidgetConfig> {
    const defaults = createDefaultWidgets();
    const saved = this.store.get('widgets', defaults) as Partial<
      Record<WidgetId, WidgetConfig>
    >;
    const powerGraphLegacy = this.getMergedPowerGraphSettings();
    const minimapLegacy = this.getMergedMiniMapSettings();
    const merged = {} as Record<WidgetId, WidgetConfig>;
    (Object.keys(defaults) as WidgetId[]).forEach((id) => {
      const savedWidget = saved[id];
      const mergedOptions: WidgetOptions = {
        ...(defaults[id].options ?? {}),
        ...(savedWidget?.options ?? {}),
      };

      if (
        id === 'power-graph' &&
        savedWidget?.options?.showHeartRate === undefined
      ) {
        mergedOptions.showHeartRate = powerGraphLegacy.showHeartRate;
      }
      if (
        id === 'minimap' &&
        savedWidget?.options?.showMapBackground === undefined
      ) {
        mergedOptions.showMapBackground = minimapLegacy.showMapBackground;
      }

      merged[id] = savedWidget
        ? {
            ...defaults[id],
            ...savedWidget,
            label: defaults[id].label,
            description: defaults[id].description,
            options: mergedOptions,
          }
        : {
            ...defaults[id],
            options: mergedOptions,
          };
    });
    return merged;
  }

  private getMergedPowerGraphSettings(): PowerGraphSettings {
    const saved = this.store.get(
      'powerGraph',
      DEFAULT_POWER_GRAPH_SETTINGS
    ) as Partial<PowerGraphSettings>;
    const rawMin = Number(saved.windowMinutes);
    const windowMinutes: PowerGraphWindowMinutes =
      rawMin === 5 || rawMin === 15 ? rawMin : 10;
    return {
      windowMinutes,
      showHeartRate:
        typeof saved.showHeartRate === 'boolean'
          ? saved.showHeartRate
          : DEFAULT_POWER_GRAPH_SETTINGS.showHeartRate,
    };
  }

  private getMergedMiniMapSettings(): MiniMapSettings {
    const saved = this.store.get(
      'minimap',
      DEFAULT_MINIMAP_SETTINGS
    ) as Partial<MiniMapSettings>;
    const orientation: MiniMapOrientation =
      saved.orientation === 'north-up' ? 'north-up' : 'heading-up';
    const zoom: MiniMapZoom =
      saved.zoom === 'close' || saved.zoom === 'far' ? saved.zoom : 'medium';
    return {
      orientation,
      zoom,
      showMapBackground:
        typeof saved.showMapBackground === 'boolean'
          ? saved.showMapBackground
          : DEFAULT_MINIMAP_SETTINGS.showMapBackground,
      showElevationProfile:
        typeof saved.showElevationProfile === 'boolean'
          ? saved.showElevationProfile
          : DEFAULT_MINIMAP_SETTINGS.showElevationProfile,
    };
  }

  private getMergedElevationSettings(): ElevationSettings {
    const saved = this.store.get(
      'elevation',
      DEFAULT_ELEVATION_SETTINGS
    ) as Partial<ElevationSettings>;
    const behind = Number(saved.behindMeters);
    return {
      behindMeters: Number.isFinite(behind)
        ? Math.min(1000, Math.max(0, Math.round(behind)))
        : DEFAULT_ELEVATION_SETTINGS.behindMeters,
      aheadMeters: normalizeAheadMeters(saved.aheadMeters, DEFAULT_ELEVATION_SETTINGS.aheadMeters),
    };
  }

  public updateElevationSettings(partial: Partial<ElevationSettings>): OverlayAppState {
    const current = this.getMergedElevationSettings();
    const behind =
      partial.behindMeters !== undefined ? Number(partial.behindMeters) : current.behindMeters;
    const next: ElevationSettings = {
      behindMeters: Number.isFinite(behind)
        ? Math.min(1000, Math.max(0, Math.round(behind)))
        : current.behindMeters,
      aheadMeters:
        partial.aheadMeters !== undefined
          ? normalizeAheadMeters(partial.aheadMeters, current.aheadMeters)
          : current.aheadMeters,
    };
    this.store.set('elevation', next);
    this.broadcastState();
    return this.getState();
  }

  private getMergedLadderSettings(): LadderSettings {
    const saved = this.store.get('ladder', DEFAULT_LADDER_SETTINGS) as Partial<LadderSettings>;
    return {
      ...DEFAULT_LADDER_SETTINGS,
      ...saved,
    };
  }

  public registerGlobalLockShortcut(preferredOverride?: string): OverlayAppState {
    const requested =
      preferredOverride ?? this.store.get('preferredShortcut', DEFAULT_LOCK_SHORTCUT);

    globalShortcut.unregisterAll();

    const tryRegister = (accel: string): boolean => {
      try {
        return globalShortcut.register(accel, () => {
          this.toggleLock();
        });
      } catch {
        return false;
      }
    };

    if (tryRegister(requested)) {
      this.store.set('preferredShortcut', requested);
      this.activeLockShortcut = requested;
      this.shortcutFallbackNotice = null;
      console.info(
        `[Main] Raccourci global actif : ${formatAcceleratorLabel(requested)}`
      );
      this.broadcastState();
      return this.getState();
    }

    for (const candidate of FALLBACK_SHORTCUTS) {
      if (candidate === requested) continue;
      if (tryRegister(candidate)) {
        this.activeLockShortcut = candidate;
        this.shortcutFallbackNotice = `${formatAcceleratorLabel(requested)} est déjà réservé par une autre application Windows (ex. AMD Adrenalin) — repli automatique sur ${formatAcceleratorLabel(candidate)}.`;
        console.info(`[Main] ${this.shortcutFallbackNotice}`);
        this.broadcastState();
        return this.getState();
      }
    }

    this.activeLockShortcut = '';
    this.shortcutFallbackNotice = `Impossible d'enregistrer ${formatAcceleratorLabel(requested)} (déjà utilisé sous Windows). Choisissez un autre raccourci.`;
    console.warn(`[Main] ${this.shortcutFallbackNotice}`);
    this.broadcastState();
    return this.getState();
  }

  public setZwiftStateGetter(getter: () => ZwiftStatusState): void {
    this.zwiftStateGetter = getter;
  }

  public getZwiftPersistenceAdapter(): ZwiftPersistenceAdapter {
    return {
      loadMainProfile: () => this.store.get('mainProfile', null),
      saveMainProfile: (profile: MainRiderProfile | null) => {
        this.store.set('mainProfile', profile);
      },
      loadEncryptedMonitorAuth: () => this.store.get('zwiftEncryptedAuth', null),
      saveEncryptedMonitorAuth: (encryptedBase64: string | null) => {
        this.store.set('zwiftEncryptedAuth', encryptedBase64);
      },
    };
  }

  public getPowerSmoothing(): PowerSmoothing {
    return this.store.get('powerSmoothing', '3s') === '1s' ? '1s' : '3s';
  }

  public savePowerSmoothing(smoothing: PowerSmoothing): OverlayAppState {
    const normalized: PowerSmoothing = smoothing === '1s' ? '1s' : '3s';
    this.store.set('powerSmoothing', normalized);
    this.broadcastState();
    return this.getState();
  }

  public getTelemetrySource(): TelemetrySource {
    return this.store.get('telemetrySource', 'mock');
  }

  public saveTelemetrySource(source: TelemetrySource): OverlayAppState {
    this.store.set('telemetrySource', source);
    this.broadcastState();
    return this.getState();
  }

  public updatePowerGraphSettings(
    partial: Partial<PowerGraphSettings>
  ): OverlayAppState {
    const current = this.getMergedPowerGraphSettings();
    const rawMin =
      partial.windowMinutes !== undefined
        ? Number(partial.windowMinutes)
        : current.windowMinutes;
    const windowMinutes: PowerGraphWindowMinutes =
      rawMin === 5 || rawMin === 15 ? rawMin : 10;
    const next: PowerGraphSettings = {
      windowMinutes,
      showHeartRate:
        partial.showHeartRate !== undefined
          ? Boolean(partial.showHeartRate)
          : current.showHeartRate,
    };
    this.store.set('powerGraph', next);
    if (partial.showHeartRate !== undefined) {
      const currentWidgets = this.getMergedWidgets();
      currentWidgets['power-graph'] = {
        ...currentWidgets['power-graph'],
        options: {
          ...(currentWidgets['power-graph'].options ?? {}),
          showHeartRate: next.showHeartRate,
        },
      };
      this.store.set('widgets', currentWidgets);
    }
    this.broadcastState();
    return this.getState();
  }

  public updateMiniMapSettings(partial: Partial<MiniMapSettings>): OverlayAppState {
    const current = this.getMergedMiniMapSettings();
    const orientation: MiniMapOrientation =
      partial.orientation !== undefined
        ? partial.orientation === 'north-up'
          ? 'north-up'
          : 'heading-up'
        : current.orientation;
    const zoom: MiniMapZoom =
      partial.zoom !== undefined
        ? partial.zoom === 'close' || partial.zoom === 'far'
          ? partial.zoom
          : 'medium'
        : current.zoom;
    const next: MiniMapSettings = {
      orientation,
      zoom,
      showMapBackground:
        partial.showMapBackground !== undefined
          ? Boolean(partial.showMapBackground)
          : current.showMapBackground,
      showElevationProfile:
        partial.showElevationProfile !== undefined
          ? Boolean(partial.showElevationProfile)
          : current.showElevationProfile,
    };
    this.store.set('minimap', next);
    if (partial.showMapBackground !== undefined) {
      const currentWidgets = this.getMergedWidgets();
      currentWidgets.minimap = {
        ...currentWidgets.minimap,
        options: {
          ...(currentWidgets.minimap.options ?? {}),
          showMapBackground: next.showMapBackground,
        },
      };
      this.store.set('widgets', currentWidgets);
    }
    this.broadcastState();
    return this.getState();
  }

  public updateLadderSettings(partial: Partial<LadderSettings>): OverlayAppState {
    const current = this.getMergedLadderSettings();
    const next: LadderSettings = {
      ...current,
      ...partial,
      teamNameMaxLength:
        partial.teamNameMaxLength !== undefined
          ? Math.min(28, Math.max(6, Math.round(Number(partial.teamNameMaxLength))))
          : current.teamNameMaxLength,
    };
    this.store.set('ladder', next);
    this.broadcastState();
    return this.getState();
  }

  public markQuitting(): void {
    this.isQuitting = true;
  }

  public getState(): OverlayAppState {
    return {
      locked: this.store.get('locked', false),
      lockShortcut: this.activeLockShortcut,
      shortcutFallbackNotice: this.shortcutFallbackNotice,
      powerSmoothing: this.getPowerSmoothing(),
      powerGraph: this.getMergedPowerGraphSettings(),
      minimap: this.getMergedMiniMapSettings(),
      elevation: this.getMergedElevationSettings(),
      widgets: this.getMergedWidgets(),
      simulator: this.store.get('simulator', DEFAULT_SIMULATOR),
      ladder: this.getMergedLadderSettings(),
      telemetrySource: this.store.get('telemetrySource', 'mock'),
      zwift: this.zwiftStateGetter ? this.zwiftStateGetter() : DEFAULT_ZWIFT_STATUS,
    };
  }

  public getSimulatorSettings(): SimulatorSettings {
    return this.store.get('simulator', DEFAULT_SIMULATOR);
  }

  public saveSimulatorSettings(settings: SimulatorSettings): OverlayAppState {
    this.store.set('simulator', settings);
    this.broadcastState();
    return this.getState();
  }

  private getPreloadPath(): string {
    return join(__dirname, '../preload/index.js');
  }

  private loadRoute(win: BrowserWindow, hashRoute: string): void {
    const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
    if (devServerUrl) {
      void win.loadURL(`${devServerUrl}#${hashRoute}`);
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'), {
        hash: hashRoute,
      });
    }
  }

  public openControlPanel(): BrowserWindow {
    if (this.controlWindow && !this.controlWindow.isDestroyed()) {
      if (this.controlWindow.isMinimized()) {
        this.controlWindow.restore();
      }
      this.controlWindow.show();
      this.controlWindow.focus();
      return this.controlWindow;
    }

    const win = new BrowserWindow({
      title: 'Saucisson — Zwift Overlay Control Panel',
      width: 820,
      height: 820,
      minWidth: 640,
      minHeight: 600,
      backgroundColor: '#0f172a',
      autoHideMenuBar: true,
      skipTaskbar: false,
      show: false,
      webPreferences: {
        preload: this.getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.show();
      }
    });

    win.on('close', () => {
      this.isQuitting = true;
      for (const timer of this.boundsSaveTimers.values()) {
        clearTimeout(timer);
      }
      this.boundsSaveTimers.clear();

      for (const widgetWin of this.widgetWindows.values()) {
        if (!widgetWin.isDestroyed()) {
          widgetWin.destroy();
        }
      }
      this.widgetWindows.clear();
    });

    win.on('closed', () => {
      this.controlWindow = null;
      app.quit();
    });

    this.controlWindow = win;
    this.loadRoute(win, '/control-panel');
    return win;
  }

  public syncInitialWidgets(): void {
    const { widgets } = this.getState();
    (Object.keys(widgets) as WidgetId[]).forEach((id) => {
      if (widgets[id].visible) {
        this.openWidget(id);
      }
    });
  }

  public openWidget(id: WidgetId): BrowserWindow {
    const existing = this.widgetWindows.get(id);
    if (existing && !existing.isDestroyed()) {
      existing.showInactive();
      this.applyOverlayStandards(existing);
      return existing;
    }

    const widgets = this.getMergedWidgets();
    const config = widgets[id];

    const minWidth = MIN_SIZE_BY_WIDGET[id].w;
    const minHeight = MIN_SIZE_BY_WIDGET[id].h;

    const win = new BrowserWindow({
      x: config.x,
      y: config.y,
      width: config.width,
      height: config.height,
      minWidth,
      minHeight,
      transparent: true,
      backgroundColor: '#00000000',
      frame: false,
      alwaysOnTop: true,
      hasShadow: false,
      resizable: true,
      skipTaskbar: true,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      show: false,
      webPreferences: {
        preload: this.getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });

    this.applyOverlayStandards(win);

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.showInactive();
        this.applyOverlayStandards(win);
      }
    });

    const scheduleSaveBounds = (): void => {
      if (this.isQuitting || win.isDestroyed()) {
        return;
      }
      const prevTimer = this.boundsSaveTimers.get(id);
      if (prevTimer) {
        clearTimeout(prevTimer);
      }
      const timer = setTimeout(() => {
        this.boundsSaveTimers.delete(id);
        if (this.isQuitting || win.isDestroyed()) {
          return;
        }
        const bounds = win.getBounds();
        const currentWidgets = this.getMergedWidgets();
        currentWidgets[id] = {
          ...currentWidgets[id],
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        };
        this.store.set('widgets', currentWidgets);
        this.broadcastState();
      }, 150);
      this.boundsSaveTimers.set(id, timer);
    };

    win.on('move', scheduleSaveBounds);
    win.on('resize', scheduleSaveBounds);

    win.on('closed', () => {
      this.widgetWindows.delete(id);
      if (!this.isQuitting) {
        const currentWidgets = this.getMergedWidgets();
        if (currentWidgets[id].visible) {
          currentWidgets[id] = { ...currentWidgets[id], visible: false };
          this.store.set('widgets', currentWidgets);
          this.broadcastState();
        }
      }
    });

    this.widgetWindows.set(id, win);
    this.loadRoute(win, `/widget/${id}`);
    return win;
  }

  public closeWidget(id: WidgetId): void {
    const pendingTimer = this.boundsSaveTimers.get(id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.boundsSaveTimers.delete(id);
    }

    const win = this.widgetWindows.get(id);
    if (win && !win.isDestroyed()) {
      const bounds = win.getBounds();
      const currentWidgets = this.getMergedWidgets();
      currentWidgets[id] = {
        ...currentWidgets[id],
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        visible: false,
      };
      this.store.set('widgets', currentWidgets);
      this.widgetWindows.delete(id);
      win.destroy();
    }
  }

  public setWidgetVisible(id: WidgetId, visible: boolean): OverlayAppState {
    const currentWidgets = this.getMergedWidgets();
    currentWidgets[id] = {
      ...currentWidgets[id],
      visible,
    };
    this.store.set('widgets', currentWidgets);

    if (visible) {
      this.openWidget(id);
    } else {
      this.closeWidget(id);
    }

    this.broadcastState();
    return this.getState();
  }

  public updateWidgetBounds(
    id: WidgetId,
    bounds: Partial<WidgetBounds>
  ): OverlayAppState {
    const pendingTimer = this.boundsSaveTimers.get(id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.boundsSaveTimers.delete(id);
    }

    const currentWidgets = this.getMergedWidgets();
    const current = currentWidgets[id];
    if (!current) {
      return this.getState();
    }

    const minSize = MIN_SIZE_BY_WIDGET[id];
    const nextX =
      bounds.x !== undefined && Number.isFinite(Number(bounds.x))
        ? Math.round(Number(bounds.x))
        : current.x;
    const nextY =
      bounds.y !== undefined && Number.isFinite(Number(bounds.y))
        ? Math.round(Number(bounds.y))
        : current.y;
    const nextWidth =
      bounds.width !== undefined && Number.isFinite(Number(bounds.width))
        ? Math.max(minSize.w, Math.round(Number(bounds.width)))
        : current.width;
    const nextHeight =
      bounds.height !== undefined && Number.isFinite(Number(bounds.height))
        ? Math.max(minSize.h, Math.round(Number(bounds.height)))
        : current.height;

    let finalBounds: WidgetBounds = {
      x: nextX,
      y: nextY,
      width: nextWidth,
      height: nextHeight,
    };

    const existing = this.widgetWindows.get(id);
    if (existing && !existing.isDestroyed()) {
      existing.setBounds(finalBounds);
      const actual = existing.getBounds();
      finalBounds = {
        x: actual.x,
        y: actual.y,
        width: actual.width,
        height: actual.height,
      };
    }

    currentWidgets[id] = {
      ...current,
      x: finalBounds.x,
      y: finalBounds.y,
      width: finalBounds.width,
      height: finalBounds.height,
    };
    this.store.set('widgets', currentWidgets);
    this.broadcastState();
    return this.getState();
  }

  public resetWidgetConfig(id: WidgetId): OverlayAppState {
    const pendingTimer = this.boundsSaveTimers.get(id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.boundsSaveTimers.delete(id);
    }

    const defaults = createDefaultWidgets();
    const defaultCfg = defaults[id];
    if (!defaultCfg) {
      return this.getState();
    }

    const currentWidgets = this.getMergedWidgets();
    currentWidgets[id] = {
      ...defaultCfg,
      options: { ...(defaultCfg.options ?? {}) },
    };
    this.store.set('widgets', currentWidgets);

    if (id === 'power-graph') {
      const currentPg = this.getMergedPowerGraphSettings();
      this.store.set('powerGraph', {
        ...currentPg,
        showHeartRate: Boolean(defaultCfg.options?.showHeartRate ?? true),
      });
    } else if (id === 'minimap') {
      const currentMm = this.getMergedMiniMapSettings();
      this.store.set('minimap', {
        ...currentMm,
        showMapBackground: Boolean(defaultCfg.options?.showMapBackground ?? false),
      });
    }

    const existing = this.widgetWindows.get(id);
    if (defaultCfg.visible) {
      if (existing && !existing.isDestroyed()) {
        existing.setBounds({
          x: defaultCfg.x,
          y: defaultCfg.y,
          width: defaultCfg.width,
          height: defaultCfg.height,
        });
        this.applyOverlayStandards(existing);
      } else {
        this.openWidget(id);
      }
    } else if (existing && !existing.isDestroyed()) {
      this.widgetWindows.delete(id);
      existing.destroy();
    }

    this.broadcastState();
    return this.getState();
  }

  public updateWidgetOptions(
    id: WidgetId,
    options: WidgetOptions
  ): OverlayAppState {
    const currentWidgets = this.getMergedWidgets();
    const current = currentWidgets[id];
    if (!current) {
      return this.getState();
    }

    const sanitized: WidgetOptions = {};
    for (const [key, value] of Object.entries(options ?? {})) {
      if (
        typeof value === 'boolean' ||
        typeof value === 'number' ||
        typeof value === 'string'
      ) {
        sanitized[key] = value;
      }
    }

    const nextOptions: WidgetOptions = {
      ...(current.options ?? {}),
      ...sanitized,
    };

    currentWidgets[id] = {
      ...current,
      options: nextOptions,
    };
    this.store.set('widgets', currentWidgets);

    if (
      id === 'power-graph' &&
      typeof sanitized.showHeartRate === 'boolean'
    ) {
      const currentPg = this.getMergedPowerGraphSettings();
      this.store.set('powerGraph', {
        ...currentPg,
        showHeartRate: sanitized.showHeartRate,
      });
    } else if (
      id === 'minimap' &&
      typeof sanitized.showMapBackground === 'boolean'
    ) {
      const currentMm = this.getMergedMiniMapSettings();
      this.store.set('minimap', {
        ...currentMm,
        showMapBackground: sanitized.showMapBackground,
      });
    }

    this.broadcastState();
    return this.getState();
  }

  public resetWidgets(): OverlayAppState {
    const defaults = createDefaultWidgets();
    this.store.set('widgets', defaults);
    this.store.set('locked', false);
    this.store.set('powerGraph', {
      ...this.getMergedPowerGraphSettings(),
      showHeartRate: Boolean(defaults['power-graph'].options?.showHeartRate ?? true),
    });
    this.store.set('minimap', {
      ...this.getMergedMiniMapSettings(),
      showMapBackground: Boolean(defaults.minimap.options?.showMapBackground ?? false),
    });

    (Object.keys(defaults) as WidgetId[]).forEach((id) => {
      const pendingTimer = this.boundsSaveTimers.get(id);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        this.boundsSaveTimers.delete(id);
      }

      const cfg = defaults[id];
      const existing = this.widgetWindows.get(id);
      if (cfg.visible) {
        if (existing && !existing.isDestroyed()) {
          existing.setBounds({
            x: cfg.x,
            y: cfg.y,
            width: cfg.width,
            height: cfg.height,
          });
          this.applyOverlayStandards(existing);
        } else {
          this.openWidget(id);
        }
      } else if (existing && !existing.isDestroyed()) {
        this.widgetWindows.delete(id);
        existing.destroy();
      }
    });

    this.broadcastState();
    return this.getState();
  }

  public toggleLock(): OverlayAppState {
    const nextLocked = !this.store.get('locked', false);
    return this.setLock(nextLocked);
  }

  public setLock(locked: boolean): OverlayAppState {
    this.store.set('locked', locked);
    for (const win of this.widgetWindows.values()) {
      if (!win.isDestroyed()) {
        this.applyOverlayStandards(win);
      }
    }
    this.broadcastState();
    return this.getState();
  }

  private applyOverlayStandards(win: BrowserWindow): void {
    const locked = this.store.get('locked', false);
    win.setAlwaysOnTop(true, 'screen-saver');
    if (locked) {
      win.setIgnoreMouseEvents(true, { forward: true });
    } else {
      win.setIgnoreMouseEvents(false);
    }
  }

  public broadcastState(): void {
    const state = this.getState();
    if (this.controlWindow && !this.controlWindow.isDestroyed()) {
      this.controlWindow.webContents.send(IPC_CHANNELS.STATE_UPDATED, state);
    }
    for (const win of this.widgetWindows.values()) {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.STATE_UPDATED, state);
      }
    }
  }
}
