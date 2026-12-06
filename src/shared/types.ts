export type PowerZone = 'Z1' | 'Z2' | 'Z3' | 'Z4' | 'Z5' | 'Z6';

export type EffortIntensity = 'endurance' | 'threshold' | 'sprint';

export type WidgetId =
  | 'power'
  | 'route-info'
  | 'music'
  | 'nearby'
  | 'ladder'
  | 'groups'
  | 'power-graph'
  | 'minimap'
  | 'elevation';

export type TelemetrySource = 'mock' | 'zwift';

export type PowerSmoothing = '1s' | '3s';

export type PowerGraphWindowMinutes = 5 | 10 | 15;

export interface PowerGraphSettings {
  windowMinutes: PowerGraphWindowMinutes;
  showHeartRate: boolean;
}

export type MiniMapOrientation = 'heading-up' | 'north-up';

export type MiniMapZoom = 'close' | 'medium' | 'far';

export interface MiniMapSettings {
  orientation: MiniMapOrientation;
  zoom: MiniMapZoom;
  showMapBackground: boolean;
  /** Affiche la bande de profil altimétrique du parcours en bas de la Mini-Map */
  showElevationProfile: boolean;
}

export type ElevationAheadMeters = 1000 | 1500 | 2000;

export interface ElevationSettings {
  /** Distance affichée derrière le joueur (m) */
  behindMeters: number;
  /** Distance affichée devant le joueur (m) */
  aheadMeters: ElevationAheadMeters;
}

/** Source du profil altimétrique de référence */
export type ElevationProfileSource = 'road' | 'mock-scripted';

/** Contexte léger permettant aux widgets de reconstruire le profil (aucune géométrie transmise) */
export interface ElevationContext {
  /** 'road' : profil extrait de roads.json (worldId/roadId/reverse) ; 'mock-scripted' : profil synthétique du Simulateur */
  source: ElevationProfileSource;
  /** Sens de circulation inverse sur la route */
  reverse: boolean;
  /** Distance du joueur sur le profil dans le sens de marche (m), ou null si elle doit être projetée côté renderer */
  distanceM: number | null;
  /** Longueur totale du profil (m) si connue de la source */
  lengthM: number | null;
}

export type LadderScoringMode = 'live' | 'optimistic';

export type ZwiftConnectionStatus =
  | 'disconnected'
  | 'authenticating'
  | 'connecting_udp'
  | 'waiting_for_rider'
  | 'connected'
  | 'error';

/** Profil principal stocké localement en clair dans electron-store (sans aucun token actif) */
export interface MainRiderProfile {
  riderId: number;
  name: string;
  weightKg: number;
  ftp: number;
  syncedAt: string;
}

export interface ManualMainProfileInput {
  riderId: number;
  name: string;
  weightKg: number;
  ftp: number;
}

export interface MonitorLoginPayload {
  email: string;
  password: string;
}

export interface ZwiftStatusState {
  status: ZwiftConnectionStatus;
  lastError: string | null;
  /** Indique qu'une synchronisation ponctuelle ("One-Shot") du profil principal est en cours */
  syncingMainProfile: boolean;
  /** Profil du coureur principal lu depuis le cache local electron-store ('mainProfile') */
  mainProfile: MainRiderProfile | null;
  /** Identifiant riderId du compte secondaire spectateur ('monitor') */
  monitorRiderId: number | null;
  savedMonitorEmail: string | null;
  hasSavedMonitorCredentials: boolean;
  /** Serveur UDP actif (ex: "52.xx.xx.xx:3024 · Monde #6") */
  udpServerInfo: string | null;
}

export interface NearbyRider {
  id: string;
  name: string;
  team: string;
  /** Écart en secondes par rapport au joueur : négatif = devant, positif = derrière */
  gap: number;
  wkg: number;
  /** Puissance instantanée du coureur (W) */
  power: number;
  /** Fréquence cardiaque du coureur (bpm) */
  heartRate: number;
  /** Vitesse actuelle du coureur (km/h) */
  speed: number;
  /** Économie d'aspiration / draft du coureur (W) */
  draft: number;
  /** Coordonnée X monde en mètres */
  x: number;
  /** Coordonnée Y monde en mètres */
  y: number;
}

export interface RiderGroup {
  id: string;
  /** Nombre de coureurs dans le groupe */
  size: number;
  /** Alias rétrocompatible de size */
  riderCount: number;
  /** true si le joueur principal appartient à ce groupe */
  isPlayerGroup: boolean;
  /** Alias rétrocompatible de isPlayerGroup */
  isMyGroup: boolean;
  /** Écart en secondes (0 pour le groupe du joueur, négatif devant, positif derrière) */
  gapSeconds: number;
  /** Alias rétrocompatible de gapSeconds */
  gapSec: number;
  /** Puissance moyenne du groupe (W) */
  avgPower: number;
  /** Vitesse moyenne du groupe (km/h) */
  avgSpeed: number;
  /** Alias rétrocompatible de avgSpeed */
  speedKmh: number;
  /** Ratio W/kg moyen du groupe */
  avgWkg: number;
  /** Libellé principal : initiales (ex. "JF") si solo, "YOU" si joueur, sinon "G1", "G2", etc. */
  label: string;
  /** Sous-libellé optionnel (ex. rang "G1", "G2" sous "YOU") */
  subLabel?: string;
}

export interface SessionStats {
  elapsedSec: number;
  distanceKm: number;
  elevationGainM: number;
  avgPower: number;
  normalizedPower: number;
  maxPower: number;
  kj: number;
}

export interface RouteInfo {
  /** Nom du parcours ou de l'événement (fallback "Sortie libre") */
  routeName: string;
  /** Temps écoulé de la sortie (secondes) */
  elapsedTimeSec: number;
  /** Distance parcourue (km) */
  distanceKm: number;
  /** Distance totale du parcours ou de l'événement (km), ou null si inconnue */
  totalDistanceKm: number | null;
  /** Distance restante (km), ou null si totalDistanceKm est null */
  remainingDistanceKm: number | null;
  /** Dénivelé positif cumulé D+ (m) */
  elevationGainM: number;
  /** Temps restant estimé en secondes (ETA), ou null si non calculable */
  etaSec: number | null;
}

export interface MediaInfo {
  title: string;
  artist: string;
  album?: string;
  isPlaying: boolean;
  thumbnail?: string | null; // Data URL base64 (image/jpeg ou image/png)
  sourceApp?: string;
}

export interface MediaWsMessage {
  type: 'media';
  data: MediaInfo | null;
}

export interface PowerHistoryPoint {
  t: number;
  power: number;
  hr: number;
  zone: PowerZone;
}

export interface TelemetryData {
  timestamp: number;
  /** Puissance instantanée (W) */
  power: number;
  /** Moyenne glissante 3 secondes (W) */
  power3s: number;
  /** Moyenne glissante 10 secondes (W) */
  power10s: number;
  /** Ratio puissance/poids (W/kg) basé sur power3s */
  wkg: number;
  /** Poids configuré du cycliste (kg) */
  weightKg: number;
  /** FTP configurée du cycliste (W) */
  ftp: number;
  /** Zone de puissance Coggan (Z1 à Z6) */
  powerZone: PowerZone;
  /** Mode de lissage d'affichage de la puissance ('1s' instantané ou '3s' lissé), diffusé aussi vers OBS */
  powerSmoothing: PowerSmoothing;
  /** Fréquence cardiaque (bpm) */
  heartRate: number;
  /** Cadence de pédalage (rpm) */
  cadence: number;
  /** Vitesse actuelle (km/h) */
  speed: number;
  /** Pente actuelle (%) */
  grade: number;
  /** Identifiant normalisé du monde Zwift (1 = Watopia, 9 = Makuri Islands, 10 = France, etc.) */
  worldId: number;
  /** Identifiant de la route actuelle dans le monde Zwift (0..N) */
  roadId: number;
  /** Position X du joueur en mètres */
  x: number;
  /** Position Y du joueur en mètres */
  y: number;
  /** Altitude actuelle du joueur en mètres */
  altitude: number;
  /** Cap du joueur en radians dans le plan (x, y) via atan2(dy, dx) */
  heading: number;
  /** Contexte du profil altimétrique (route + sens + position curviligne) */
  elevation: ElevationContext;
  /** Économie d'aspiration / draft historique (W) */
  draft: number;
  /** Puissance économisée par l'aspiration (W) */
  draftWatts: number;
  /** Intensité d'aspiration normalisée (0 à 100%) */
  draftPercent: number;
  /** Liste des coureurs les plus proches autour du joueur */
  nearbyRiders: NearbyRider[];
  /** Pelotons détectés autour du joueur (seuil < 2.5s) */
  groups: RiderGroup[];
  /** Statistiques cumulées de la session courante (NP, Avg, Max, kJ, D+, Chrono) */
  sessionStats: SessionStats;
  /** Informations du parcours en cours (nom, chrono, distance, restant, D+, ETA) */
  routeInfo: RouteInfo;
  /** Historique glissant des 60 dernières secondes */
  powerHistory: PowerHistoryPoint[];
}

export type WidgetOptionValue = boolean | number | string;
export type WidgetOptions = Record<string, WidgetOptionValue>;

export interface WidgetBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WidgetConfig {
  id: WidgetId;
  label: string;
  description: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  options?: Record<string, boolean | number | string>;
}

export const DEFAULT_WIDGET_CONFIGS: Record<WidgetId, WidgetConfig> = {
  power: {
    id: 'power',
    label: 'Puissance & Métriques',
    description: 'Power Pill horizontale : W, W/kg par zone FTP, FC, cadence, vitesse & draft',
    x: 96,
    y: 96,
    width: 560,
    height: 100,
    visible: true,
    options: {
      showWkg: true,
      showHeartRate: true,
      showCadence: true,
      showSpeed: true,
      showDraft: true,
      showSparkline: true,
    },
  },
  'route-info': {
    id: 'route-info',
    label: 'Infos Parcours (Route)',
    description: 'Barre compacte : parcours, chrono, distance, restant, D+, ETA & progression',
    x: 96,
    y: 208,
    width: 460,
    height: 72,
    visible: true,
    options: {
      showRouteName: true,
      showElapsedTime: true,
      showRemaining: true,
      showElevationGain: true,
      showEta: true,
      showProgressBar: true,
    },
  },
  music: {
    id: 'music',
    label: 'Musique en cours',
    description: 'Contrôles média Windows (SMTC) : pochette, titre, artiste & égaliseur',
    x: 96,
    y: 292,
    width: 320,
    height: 68,
    visible: true,
    options: {
      showThumbnail: true,
      showEqualizer: true,
      hideWhenPaused: false,
    },
  },
  'power-graph': {
    id: 'power-graph',
    label: 'Graphique Puissance & FC',
    description: 'Ruban panoramique Canvas (5m / 10m / 15m) coloré Z1–Z6 + courbe FC',
    x: 330,
    y: 834,
    width: 900,
    height: 110,
    visible: true,
    options: {
      showHeartRate: true,
      showFtpLine: true,
    },
  },
  nearby: {
    id: 'nearby',
    label: 'Coureurs Proches (Nearby)',
    description: 'Nearby Strip vertical des coureurs autour du joueur',
    x: 1140,
    y: 96,
    width: 320,
    height: 370,
    visible: true,
    options: {
      showTeamTag: true,
      showWkg: true,
      showZoneBar: true,
    },
  },
  groups: {
    id: 'groups',
    label: 'Pelotons (Group Gaps)',
    description: 'Écarts entre pelotons (< 2.5s), effectifs et W/kg moyens',
    x: 1100,
    y: 488,
    width: 365,
    height: 265,
    visible: true,
    options: {
      showAvgPower: true,
      showAvgSpeed: true,
    },
  },
  ladder: {
    id: 'ladder',
    label: 'Ladder Race (5v5)',
    description: 'Score 5v5 Club Ladder, groupes tactiques et Speed Delta (mod O101)',
    x: 96,
    y: 458,
    width: 315,
    height: 450,
    visible: false,
    options: {},
  },
  minimap: {
    id: 'minimap',
    label: 'Mini-Map Radar',
    description: 'Radar vectoriel 60 FPS : cap en haut / nord, coureurs proches, pente % & profil du parcours',
    x: 880,
    y: 96,
    width: 240,
    height: 290,
    visible: true,
    options: {
      showMapBackground: false,
      showWorldName: true,
      showGrade: true,
    },
  },
  elevation: {
    id: 'elevation',
    label: 'Profil de la zone (Dénivelé)',
    description: 'Zoom altimétrique −200 m / +1–2 km coloré par pente, coureurs proches & position',
    x: 700,
    y: 710,
    width: 420,
    height: 110,
    visible: true,
    options: {},
  },
};

export interface SimulatorSettings {
  weightKg: number;
  ftp: number;
  intensity: EffortIntensity;
}

export interface LadderSettings {
  scoringMode: LadderScoringMode;
  myTeamName: string;
  myTeamBadge: string;
  /** Liste optionnelle de riderIds séparés par virgules (ex: "150437,5251508") */
  myTeamRiders: string;
  opponentTeamName: string;
  opponentTeamBadge: string;
  /** Liste optionnelle de riderIds adverses séparés par virgules */
  opponentTeamRiders: string;
  teamNameMaxLength: number;
  showUnassignedNearby: boolean;
}

export interface OverlayAppState {
  locked: boolean;
  lockShortcut: string;
  shortcutFallbackNotice: string | null;
  powerSmoothing: PowerSmoothing;
  powerGraph: PowerGraphSettings;
  minimap: MiniMapSettings;
  elevation: ElevationSettings;
  widgets: Record<WidgetId, WidgetConfig>;
  simulator: SimulatorSettings;
  ladder: LadderSettings;
  telemetrySource: TelemetrySource;
  zwift: ZwiftStatusState;
}

export const IPC_CHANNELS = {
  GET_STATE: 'overlay:get-state',
  STATE_UPDATED: 'overlay:state-updated',
  TOGGLE_LOCK: 'overlay:toggle-lock',
  SET_LOCK: 'overlay:set-lock',
  SET_LOCK_SHORTCUT: 'overlay:set-lock-shortcut',
  SET_POWER_SMOOTHING: 'overlay:set-power-smoothing',
  SET_WIDGET_VISIBLE: 'overlay:set-widget-visible',
  UPDATE_WIDGET_BOUNDS: 'overlay:update-widget-bounds',
  RESET_WIDGET_CONFIG: 'overlay:reset-widget-config',
  UPDATE_WIDGET_OPTIONS: 'overlay:update-widget-options',
  RESET_WIDGETS: 'overlay:reset-widgets',
  UPDATE_SIMULATOR: 'simulator:update-settings',
  UPDATE_POWER_GRAPH_SETTINGS: 'power-graph:update-settings',
  UPDATE_MINIMAP_SETTINGS: 'minimap:update-settings',
  UPDATE_ELEVATION_SETTINGS: 'elevation:update-settings',
  UPDATE_LADDER_SETTINGS: 'ladder:update-settings',
  RESET_SESSION: 'telemetry:reset-session',
  SET_TELEMETRY_SOURCE: 'telemetry:set-source',
  ZWIFT_SYNC_MAIN_ONCE: 'zwift:sync-main-once',
  ZWIFT_SAVE_MAIN_MANUAL: 'zwift:save-main-manual',
  ZWIFT_LOGIN_MONITOR: 'zwift:login-monitor',
  ZWIFT_RECONNECT_MONITOR: 'zwift:reconnect-monitor',
  ZWIFT_DISCONNECT_MONITOR: 'zwift:disconnect-monitor',
  ZWIFT_CLEAR_MONITOR_CREDENTIALS: 'zwift:clear-monitor-credentials',
  OPEN_CONTROL_PANEL: 'overlay:open-control-panel',
} as const;

export interface OverlayApi {
  getState: () => Promise<OverlayAppState>;
  toggleLock: () => Promise<OverlayAppState>;
  setLock: (locked: boolean) => Promise<OverlayAppState>;
  setLockShortcut: (accelerator: string) => Promise<OverlayAppState>;
  setPowerSmoothing: (smoothing: PowerSmoothing) => Promise<OverlayAppState>;
  setWidgetVisible: (id: WidgetId, visible: boolean) => Promise<OverlayAppState>;
  updateWidgetBounds: (
    id: WidgetId,
    bounds: WidgetBounds
  ) => Promise<OverlayAppState>;
  resetWidgetConfig: (id: WidgetId) => Promise<OverlayAppState>;
  updateWidgetOptions: (
    id: WidgetId,
    options: Record<string, boolean | number | string>
  ) => Promise<OverlayAppState>;
  resetWidgets: () => Promise<OverlayAppState>;
  updateSimulator: (settings: Partial<SimulatorSettings>) => Promise<OverlayAppState>;
  updatePowerGraphSettings: (
    settings: Partial<PowerGraphSettings>
  ) => Promise<OverlayAppState>;
  updateMiniMapSettings: (
    settings: Partial<MiniMapSettings>
  ) => Promise<OverlayAppState>;
  updateElevationSettings: (
    settings: Partial<ElevationSettings>
  ) => Promise<OverlayAppState>;
  updateLadderSettings: (settings: Partial<LadderSettings>) => Promise<OverlayAppState>;
  resetSession: () => Promise<void>;
  setTelemetrySource: (source: TelemetrySource) => Promise<OverlayAppState>;
  syncMainProfileOnce: (email: string, password: string) => Promise<OverlayAppState>;
  saveMainProfileManual: (profile: ManualMainProfileInput) => Promise<OverlayAppState>;
  loginMonitor: (payload: MonitorLoginPayload) => Promise<OverlayAppState>;
  reconnectSavedMonitor: () => Promise<OverlayAppState>;
  disconnectMonitor: () => Promise<OverlayAppState>;
  clearMonitorCredentials: () => Promise<OverlayAppState>;
  openControlPanel: () => Promise<void>;
  onStateUpdated: (callback: (state: OverlayAppState) => void) => () => void;
}

export const WS_PORT = 8080;
export const WS_URL = `ws://localhost:${WS_PORT}`;

export const HTTP_WIDGET_HOST = '127.0.0.1';
export const HTTP_WIDGET_PORT = 8081;
export const OBS_WIDGET_BASE_URL = `http://localhost:${HTTP_WIDGET_PORT}`;
