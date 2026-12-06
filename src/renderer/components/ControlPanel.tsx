import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  Copy,
  Database,
  Eye,
  EyeOff,
  Flame,
  Gauge,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mountain,
  Music,
  Pencil,
  Radio,
  RefreshCw,
  RotateCcw,
  Route,
  Save,
  ShieldCheck,
  Sliders,
  TimerReset,
  Trash2,
  Trophy,
  Unlock,
  UserCheck,
  Users,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import {
  OBS_WIDGET_BASE_URL,
  WS_URL,
  type EffortIntensity,
  type ElevationAheadMeters,
  type MiniMapOrientation,
  type MiniMapZoom,
  type PowerGraphWindowMinutes,
  type WidgetBounds,
  type WidgetConfig,
  type WidgetId,
  type WidgetOptions,
  type ZwiftStatusState,
} from '../../shared/types';
import { useOverlayControl } from '../hooks/useOverlayControl';
import { useTelemetry } from '../hooks/useTelemetry';

const SHORTCUT_PRESETS: Array<{ value: string; label: string }> = [
  { value: 'CommandOrControl+Shift+L', label: 'Ctrl + Shift + L' },
  { value: 'CommandOrControl+Alt+L', label: 'Ctrl + Alt + L' },
  { value: 'CommandOrControl+Shift+U', label: 'Ctrl + Shift + U' },
  { value: 'CommandOrControl+Shift+O', label: 'Ctrl + Shift + O' },
  { value: 'F9', label: 'F9' },
];

const INTENSITY_OPTIONS: Array<{
  value: EffortIntensity;
  label: string;
  subtitle: string;
  accent: string;
}> = [
  {
    value: 'endurance',
    label: 'Endurance',
    subtitle: '~66% FTP · Zone Z2 fluide',
    accent: 'border-sky-400 bg-sky-500/15 text-sky-200',
  },
  {
    value: 'threshold',
    label: 'Seuil',
    subtitle: '~98% FTP · Zone Z4 soutenue',
    accent: 'border-amber-400 bg-amber-500/15 text-amber-200',
  },
  {
    value: 'sprint',
    label: 'Sprint',
    subtitle: '~185% FTP · Attaque Z6',
    accent: 'border-rose-400 bg-rose-500/15 text-rose-200',
  },
];

function renderZwiftStatusBadge(zwift: ZwiftStatusState): React.ReactNode {
  const riderName = zwift.mainProfile?.name ?? '';

  if (zwift.syncingMainProfile) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-500/15 border border-sky-400/40 text-sky-300">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>Synchro ponctuelle du profil…</span>
      </span>
    );
  }

  switch (zwift.status) {
    case 'authenticating':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-500/15 border border-sky-400/40 text-sky-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Authentification Monitor…</span>
        </span>
      );
    case 'connecting_udp':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-500/20 border border-indigo-400/40 text-indigo-200">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Connexion UDP…</span>
        </span>
      );
    case 'waiting_for_rider':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 border border-amber-400/40 text-amber-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>
            En attente du coureur…{riderName ? ` (${riderName})` : ''}
          </span>
        </span>
      );
    case 'connected':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 border border-emerald-400/50 text-emerald-300">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Connecté — {riderName || 'Zwifter'}</span>
        </span>
      );
    case 'error':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-500/20 border border-rose-400/50 text-rose-300">
          <AlertCircle className="w-3.5 h-3.5" />
          <span>Erreur</span>
        </span>
      );
    case 'disconnected':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-300">
          <Wifi className="w-3.5 h-3.5 text-slate-400" />
          <span>Monitor déconnecté</span>
        </span>
      );
  }
}

interface WidgetOptionDescriptor {
  key: string;
  label: string;
}

const WIDGET_DISPLAY_OPTIONS: Partial<Record<WidgetId, WidgetOptionDescriptor[]>> = {
  power: [
    { key: 'showWkg', label: 'W/kg' },
    { key: 'showHeartRate', label: 'FC (BPM)' },
    { key: 'showCadence', label: 'Cadence' },
    { key: 'showSpeed', label: 'Vitesse' },
    { key: 'showDraft', label: 'Draft' },
    { key: 'showSparkline', label: 'Micro-graphe de fond' },
  ],
  'route-info': [
    { key: 'showRouteName', label: 'Nom' },
    { key: 'showElapsedTime', label: 'Temps' },
    { key: 'showRemaining', label: 'Restant' },
    { key: 'showElevationGain', label: 'D+' },
    { key: 'showEta', label: 'ETA' },
    { key: 'showProgressBar', label: 'Barre de progression' },
  ],
  music: [
    { key: 'showThumbnail', label: 'Pochette' },
    { key: 'showEqualizer', label: 'Égaliseur' },
    { key: 'hideWhenPaused', label: 'Masquer en pause' },
  ],
  nearby: [
    { key: 'showTeamTag', label: 'Tag équipe' },
    { key: 'showWkg', label: 'W/kg' },
    { key: 'showZoneBar', label: 'Micro-barre de zone' },
  ],
  groups: [
    { key: 'showAvgPower', label: 'Puissance moyenne' },
    { key: 'showAvgSpeed', label: 'Vitesse moyenne' },
  ],
  'power-graph': [
    { key: 'showHeartRate', label: 'Courbe FC' },
    { key: 'showFtpLine', label: 'Ligne FTP' },
  ],
  minimap: [
    { key: 'showMapBackground', label: 'Fond de carte' },
    { key: 'showWorldName', label: 'Nom du monde' },
    { key: 'showGrade', label: 'Pente %' },
  ],
};

interface WidgetAdvancedAccordionProps {
  widget: WidgetConfig;
  onUpdateBounds: (id: WidgetId, bounds: WidgetBounds) => Promise<void>;
  onResetConfig: (id: WidgetId) => Promise<void>;
  onUpdateOptions: (id: WidgetId, options: WidgetOptions) => Promise<void>;
}

const WidgetAdvancedAccordion: React.FC<WidgetAdvancedAccordionProps> = ({
  widget,
  onUpdateBounds,
  onResetConfig,
  onUpdateOptions,
}) => {
  const [expanded, setExpanded] = useState<boolean>(false);
  const [draftX, setDraftX] = useState<string>(String(widget.x));
  const [draftY, setDraftY] = useState<string>(String(widget.y));
  const [draftWidth, setDraftWidth] = useState<string>(String(widget.width));
  const [draftHeight, setDraftHeight] = useState<string>(String(widget.height));
  const skipNextBlurRef = React.useRef<boolean>(false);

  useEffect(() => {
    setDraftX(String(widget.x));
    setDraftY(String(widget.y));
    setDraftWidth(String(widget.width));
    setDraftHeight(String(widget.height));
  }, [widget.x, widget.y, widget.width, widget.height]);

  const parseIntOrFallback = (raw: string, fallback: number): number => {
    const trimmed = raw.trim();
    if (trimmed === '') return fallback;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
  };

  const commitBounds = (): void => {
    if (skipNextBlurRef.current) {
      skipNextBlurRef.current = false;
      return;
    }

    const nextBounds: WidgetBounds = {
      x: parseIntOrFallback(draftX, widget.x),
      y: parseIntOrFallback(draftY, widget.y),
      width: parseIntOrFallback(draftWidth, widget.width),
      height: parseIntOrFallback(draftHeight, widget.height),
    };

    setDraftX(String(nextBounds.x));
    setDraftY(String(nextBounds.y));
    setDraftWidth(String(nextBounds.width));
    setDraftHeight(String(nextBounds.height));

    if (
      nextBounds.x !== widget.x ||
      nextBounds.y !== widget.y ||
      nextBounds.width !== widget.width ||
      nextBounds.height !== widget.height
    ) {
      void onUpdateBounds(widget.id, nextBounds);
    }
  };

  const handleFieldKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      skipNextBlurRef.current = true;
      setDraftX(String(widget.x));
      setDraftY(String(widget.y));
      setDraftWidth(String(widget.width));
      setDraftHeight(String(widget.height));
      e.currentTarget.blur();
    }
  };

  const displayOptions = WIDGET_DISPLAY_OPTIONS[widget.id] ?? [];

  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-md bg-slate-950/60 hover:bg-slate-950/90 border border-slate-800/90 text-[11px] text-slate-300 hover:text-white transition-colors"
      >
        <span className="inline-flex items-center gap-1.5 font-semibold shrink-0">
          <Sliders className="w-3 h-3 text-sky-400 shrink-0" />
          <span>Réglages</span>
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 tabular-nums truncate">
          <span className="truncate">
            {widget.width}×{widget.height} · ({widget.x}, {widget.y})
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
              expanded ? 'rotate-180 text-sky-400' : ''
            }`}
          />
        </span>
      </button>

      {expanded && (
        <div className="rounded-md bg-slate-950/80 border border-slate-800 p-2.5 space-y-2.5 text-xs">
          {/* Géométrie + Réinitialiser */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Géométrie (px)
              </span>
              <button
                type="button"
                onClick={() => void onResetConfig(widget.id)}
                title="Restaurer position, taille et options par défaut de ce widget"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Réinitialiser</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] font-semibold text-slate-400">X</span>
                <input
                  type="number"
                  value={draftX}
                  onChange={(e) => setDraftX(e.target.value)}
                  onBlur={commitBounds}
                  onKeyDown={handleFieldKeyDown}
                  className="w-full px-2 py-1 text-[11px] font-mono tabular-nums rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-400 select-text"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] font-semibold text-slate-400">Y</span>
                <input
                  type="number"
                  value={draftY}
                  onChange={(e) => setDraftY(e.target.value)}
                  onBlur={commitBounds}
                  onKeyDown={handleFieldKeyDown}
                  className="w-full px-2 py-1 text-[11px] font-mono tabular-nums rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-400 select-text"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] font-semibold text-slate-400">Largeur</span>
                <input
                  type="number"
                  min={50}
                  value={draftWidth}
                  onChange={(e) => setDraftWidth(e.target.value)}
                  onBlur={commitBounds}
                  onKeyDown={handleFieldKeyDown}
                  className="w-full px-2 py-1 text-[11px] font-mono tabular-nums rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-400 select-text"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] font-semibold text-slate-400">Hauteur</span>
                <input
                  type="number"
                  min={40}
                  value={draftHeight}
                  onChange={(e) => setDraftHeight(e.target.value)}
                  onBlur={commitBounds}
                  onKeyDown={handleFieldKeyDown}
                  className="w-full px-2 py-1 text-[11px] font-mono tabular-nums rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-400 select-text"
                />
              </label>
            </div>
          </div>

          {/* Données affichées */}
          {displayOptions.length > 0 && (
            <div className="pt-2 border-t border-slate-800/90 space-y-1.5">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Données affichées
              </span>
              <div className="space-y-1">
                {displayOptions.map((opt) => {
                  const rawVal = widget.options?.[opt.key];
                  const checked = typeof rawVal === 'boolean' ? rawVal : true;
                  return (
                    <label
                      key={opt.key}
                      className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer select-none"
                    >
                      <span>{opt.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          void onUpdateOptions(widget.id, {
                            [opt.key]: e.target.checked,
                          })
                        }
                        className="rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-0 cursor-pointer"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

type MainProfileViewMode = 'summary' | 'sync' | 'manual';

export const ControlPanel: React.FC = () => {
  const {
    state,
    toggleLock,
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
  } = useOverlayControl();
  const { telemetry, connected } = useTelemetry();

  // États du formulaire One-Shot / Édition manuelle du profil principal
  const [mainViewMode, setMainViewMode] = useState<MainProfileViewMode>('summary');
  const [syncEmail, setSyncEmail] = useState<string>('');
  const [syncPassword, setSyncPassword] = useState<string>('');

  const [manualName, setManualName] = useState<string>('');
  const [manualRiderId, setManualRiderId] = useState<string>('');
  const [manualWeightKg, setManualWeightKg] = useState<string>('80');
  const [manualFtp, setManualFtp] = useState<string>('280');

  // États du formulaire persistant du compte Monitor
  const [monitorEmail, setMonitorEmail] = useState<string>('');
  const [monitorPassword, setMonitorPassword] = useState<string>('');
  const [copiedObsWidget, setCopiedObsWidget] = useState<WidgetId | null>(null);
  const [sessionResetDone, setSessionResetDone] = useState<boolean>(false);

  const handleResetSession = async (): Promise<void> => {
    await resetSession();
    setSessionResetDone(true);
    window.setTimeout(() => {
      setSessionResetDone(false);
    }, 2000);
  };

  const savedMonitorEmail = state?.zwift.savedMonitorEmail ?? null;
  useEffect(() => {
    if (savedMonitorEmail && monitorEmail.trim() === '') {
      setMonitorEmail(savedMonitorEmail);
    }
  }, [savedMonitorEmail, monitorEmail]);

  const handleCopyObsUrl = async (id: WidgetId): Promise<void> => {
    const obsUrl = `${OBS_WIDGET_BASE_URL}/#/widget/${id}?obs=1`;
    try {
      await navigator.clipboard.writeText(obsUrl);
    } catch {
      const textArea = document.createElement('textarea');
      textArea.value = obsUrl;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
    }
    setCopiedObsWidget(id);
    window.setTimeout(() => {
      setCopiedObsWidget((prev) => (prev === id ? null : prev));
    }, 2000);
  };

  if (!state) {
    return (
      <div className="w-full h-full bg-slate-900 text-slate-200 flex items-center justify-center text-sm">
        Initialisation du Control Panel…
      </div>
    );
  }

  const {
    locked,
    lockShortcut,
    shortcutFallbackNotice,
    powerSmoothing,
    powerGraph,
    minimap,
    elevation,
    widgets,
    simulator,
    ladder,
    telemetrySource,
    zwift,
  } = state;

  const isZwiftLive = telemetrySource === 'zwift';
  const isMonitorActive =
    zwift.status === 'authenticating' ||
    zwift.status === 'connecting_udp' ||
    zwift.status === 'waiting_for_rider' ||
    zwift.status === 'connected';

  const openManualEditor = (): void => {
    const existing = zwift.mainProfile;
    setManualName(existing?.name ?? '');
    setManualRiderId(existing ? String(existing.riderId) : '');
    setManualWeightKg(existing ? String(existing.weightKg) : '80');
    setManualFtp(existing ? String(existing.ftp) : '280');
    setMainViewMode('manual');
  };

  const handleOneShotSyncSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!syncEmail.trim() || !syncPassword || zwift.syncingMainProfile) {
      return;
    }
    const pwd = syncPassword;
    setSyncPassword('');
    const updated = await syncMainProfileOnce(syncEmail.trim(), pwd);
    if (updated?.zwift.mainProfile && !updated.zwift.lastError) {
      setMainViewMode('summary');
    }
  };

  const handleManualSaveSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const parsedId = Number(manualRiderId);
    if (!Number.isFinite(parsedId) || parsedId <= 0) {
      return;
    }
    const updated = await saveMainProfileManual({
      riderId: Math.round(parsedId),
      name: manualName.trim() || `Zwifter #${Math.round(parsedId)}`,
      weightKg: Number(manualWeightKg) || 80,
      ftp: Math.round(Number(manualFtp)) || 250,
    });
    if (updated?.zwift.mainProfile && !updated.zwift.lastError) {
      setMainViewMode('summary');
    }
  };

  const handleMonitorLoginSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!monitorEmail.trim() || !monitorPassword) {
      return;
    }
    const pwd = monitorPassword;
    setMonitorPassword('');
    await loginMonitor({
      email: monitorEmail.trim(),
      password: pwd,
    });
  };

  const effectiveMainView: MainProfileViewMode =
    !zwift.mainProfile && mainViewMode === 'summary' ? 'sync' : mainViewMode;

  return (
    <div className="w-full h-full bg-slate-950 text-slate-100 overflow-y-auto select-none">
      <div className="max-w-3xl mx-auto p-6 space-y-5">
        {/* En-tête + Statut WebSocket */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-orange-500/20 border border-orange-400/40 text-orange-400">
                <Flame className="w-4 h-4" />
              </span>
              <h1 className="text-xl font-extrabold tracking-tight text-white">
                Saucisson — Zwift HUD Control Panel
              </h1>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Gestion des overlays transparents, sources OBS et télémétrie temps réel
            </p>
          </div>

          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border ${
              connected
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                : 'bg-rose-500/15 border-rose-400/40 text-rose-300'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>{connected ? `Flux Push actif (${WS_URL})` : 'WebSocket déconnecté'}</span>
          </div>
        </header>

        {/* Carte Mode Verrouillé / Déverrouillé */}
        <section className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {locked ? (
                  <Lock className="w-4 h-4 text-amber-400" />
                ) : (
                  <Unlock className="w-4 h-4 text-sky-400" />
                )}
                <h2 className="text-sm font-bold text-white">
                  Mode des Overlays :{' '}
                  <span className={locked ? 'text-amber-300' : 'text-sky-300'}>
                    {locked ? 'VERROUILLÉ (Click-through)' : 'DÉVERROUILLÉ (Édition & Déplacement)'}
                  </span>
                </h2>
              </div>
              <p className="text-xs text-slate-400">
                {locked
                  ? 'Les clics traversent les widgets vers Zwift. Les poignées et bordures sont masquées.'
                  : 'Déplacez les widgets via leur barre supérieure et redimensionnez-les par les bords.'}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <select
                aria-label="Raccourci global de verrouillage"
                value={lockShortcut || 'CommandOrControl+Alt+L'}
                onChange={(e) => void setLockShortcut(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg focus:outline-none focus:border-sky-400 cursor-pointer"
              >
                {SHORTCUT_PRESETS.map((preset) => (
                  <option key={preset.value} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void toggleLock()}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
                  locked
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                }`}
              >
                {locked ? (
                  <>
                    <Unlock className="w-4 h-4" />
                    <span>Déverrouiller</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Verrouiller</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {shortcutFallbackNotice && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-400/30 px-3 py-2 text-[11px] text-amber-200 flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{shortcutFallbackNotice}</span>
            </div>
          )}
        </section>

        {/* Section Fenêtres Widgets */}
        <section className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-bold text-white uppercase tracking-wide">
                Fenêtres Widgets & Sources OBS
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Sélecteur segmenté Puissance : 1s (Instantané) | 3s (Lissé) */}
              <div className="inline-flex items-center gap-1.5 bg-slate-950 px-2 py-1 rounded-lg border border-slate-800 text-xs">
                <span className="text-[11px] font-semibold text-slate-400">Puissance :</span>
                <button
                  type="button"
                  onClick={() => void setPowerSmoothing('1s')}
                  className={`px-2 py-0.5 rounded font-bold transition-colors ${
                    powerSmoothing === '1s'
                      ? 'bg-orange-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  1s (Instantané)
                </button>
                <button
                  type="button"
                  onClick={() => void setPowerSmoothing('3s')}
                  className={`px-2 py-0.5 rounded font-bold transition-colors ${
                    powerSmoothing === '3s'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  3s (Lissé)
                </button>
              </div>

              <button
                type="button"
                onClick={() => void resetWidgets()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Réinitialiser positions</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
            {(Object.keys(widgets) as WidgetId[]).map((id) => {
              const widget = widgets[id];
              const widgetIcons: Record<WidgetId, React.ComponentType<{ className?: string }>> = {
                power: Zap,
                'route-info': Route,
                music: Music,
                'power-graph': BarChart3,
                nearby: Users,
                groups: Layers,
                ladder: Trophy,
                minimap: Compass,
                elevation: Mountain,
              };
              const Icon = widgetIcons[id] ?? Gauge;

              return (
                <div
                  key={id}
                  className={`rounded-lg p-3.5 border transition-colors flex flex-col justify-between gap-3 ${
                    widget.visible
                      ? 'bg-slate-800/70 border-sky-500/40'
                      : 'bg-slate-900/60 border-slate-800 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-sky-400 shrink-0" />
                        <span className="text-sm font-bold text-white">{widget.label}</span>
                      </div>
                      <p className="text-xs text-slate-400">{widget.description}</p>
                    </div>
                  </div>

                  {id === 'power-graph' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-950/70 border border-slate-800 px-2.5 py-1.5 text-xs">
                      <div className="inline-flex items-center gap-1">
                        <span className="text-[11px] font-semibold text-slate-400 mr-0.5">
                          Fenêtre :
                        </span>
                        {([5, 10, 15] as PowerGraphWindowMinutes[]).map((mins) => {
                          const active = powerGraph.windowMinutes === mins;
                          return (
                            <button
                              key={mins}
                              type="button"
                              onClick={() =>
                                void updatePowerGraphSettings({ windowMinutes: mins })
                              }
                              className={`px-1.5 py-0.5 rounded text-[11px] font-bold tabular-nums transition-colors ${
                                active
                                  ? 'bg-sky-500 text-slate-950'
                                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
                              }`}
                            >
                              {mins}m
                            </button>
                          );
                        })}
                      </div>

                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={powerGraph.showHeartRate}
                          onChange={(e) =>
                            void updatePowerGraphSettings({
                              showHeartRate: e.target.checked,
                            })
                          }
                          className="rounded border-slate-600 bg-slate-900 text-rose-500 focus:ring-0 cursor-pointer"
                        />
                        <span>Courbe FC</span>
                      </label>
                    </div>
                  )}

                  {id === 'minimap' && (
                    <div className="rounded-md bg-slate-950/70 border border-slate-800 px-2.5 py-2 space-y-2 text-xs">
                      {/* Sélecteur d'orientation : Cap en haut | Nord en haut */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-400">
                          Orientation :
                        </span>
                        <div className="inline-flex items-center gap-1">
                          {(
                            [
                              { value: 'heading-up', label: 'Cap en haut' },
                              { value: 'north-up', label: 'Nord en haut' },
                            ] as Array<{ value: MiniMapOrientation; label: string }>
                          ).map((opt) => {
                            const active = minimap.orientation === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  void updateMiniMapSettings({
                                    orientation: opt.value,
                                  })
                                }
                                className={`px-1.5 py-0.5 rounded text-[11px] font-bold transition-colors ${
                                  active
                                    ? 'bg-sky-500 text-slate-950'
                                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Sélecteur de zoom : Proche | Moyen | Large + option fond monochrome */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1">
                          <span className="text-[11px] font-semibold text-slate-400 mr-0.5">
                            Zoom :
                          </span>
                          {(
                            [
                              { value: 'close', label: 'Proche' },
                              { value: 'medium', label: 'Moyen' },
                              { value: 'far', label: 'Large' },
                            ] as Array<{ value: MiniMapZoom; label: string }>
                          ).map((opt) => {
                            const active = minimap.zoom === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  void updateMiniMapSettings({ zoom: opt.value })
                                }
                                className={`px-1.5 py-0.5 rounded text-[11px] font-bold transition-colors ${
                                  active
                                    ? 'bg-sky-500 text-slate-950'
                                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>

                        <label
                          title="Affiche le fond de carte monochrome sombre du monde (public/maps/world_{id}.webp)"
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={minimap.showMapBackground}
                            onChange={(e) =>
                              void updateMiniMapSettings({
                                showMapBackground: e.target.checked,
                              })
                            }
                            className="rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-0 cursor-pointer"
                          />
                          <span>Fond de carte</span>
                        </label>
                      </div>

                      {/* Bande de profil altimétrique du parcours en bas de la Mini-Map */}
                      <label
                        title="Affiche le profil de dénivelé global de la route en cours en bas de la Mini-Map"
                        className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={minimap.showElevationProfile}
                          onChange={(e) =>
                            void updateMiniMapSettings({
                              showElevationProfile: e.target.checked,
                            })
                          }
                          className="rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-0 cursor-pointer"
                        />
                        <span>Profil de dénivelé du parcours</span>
                      </label>
                    </div>
                  )}

                  {id === 'elevation' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-950/70 border border-slate-800 px-2.5 py-1.5 text-xs">
                      <div className="inline-flex items-center gap-1">
                        <span className="text-[11px] font-semibold text-slate-400 mr-0.5">
                          Devant :
                        </span>
                        {([1000, 1500, 2000] as ElevationAheadMeters[]).map((meters) => {
                          const active = elevation.aheadMeters === meters;
                          return (
                            <button
                              key={meters}
                              type="button"
                              onClick={() => void updateElevationSettings({ aheadMeters: meters })}
                              className={`px-1.5 py-0.5 rounded text-[11px] font-bold tabular-nums transition-colors ${
                                active
                                  ? 'bg-sky-500 text-slate-950'
                                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
                              }`}
                            >
                              {meters / 1000} km
                            </button>
                          );
                        })}
                      </div>
                      <div className="inline-flex items-center gap-1">
                        <span className="text-[11px] font-semibold text-slate-400 mr-0.5">
                          Derrière :
                        </span>
                        {[100, 200, 400].map((meters) => {
                          const active = elevation.behindMeters === meters;
                          return (
                            <button
                              key={meters}
                              type="button"
                              onClick={() => void updateElevationSettings({ behindMeters: meters })}
                              className={`px-1.5 py-0.5 rounded text-[11px] font-bold tabular-nums transition-colors ${
                                active
                                  ? 'bg-sky-500 text-slate-950'
                                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
                              }`}
                            >
                              {meters} m
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2 pt-2 border-t border-slate-700/60">
                    <WidgetAdvancedAccordion
                      widget={widget}
                      onUpdateBounds={updateWidgetBounds}
                      onResetConfig={resetWidgetConfig}
                      onUpdateOptions={updateWidgetOptions}
                    />

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyObsUrl(id)}
                        title={`${OBS_WIDGET_BASE_URL}/#/widget/${id}?obs=1`}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border transition-colors ${
                          copiedObsWidget === id
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                            : 'bg-slate-900/90 hover:bg-slate-700/80 text-slate-200 border-slate-700'
                        }`}
                      >
                        {copiedObsWidget === id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Copié !</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-sky-400" />
                            <span>Copier URL OBS</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void setWidgetVisible(id, !widget.visible)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                          widget.visible
                            ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-400/40'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
                        }`}
                      >
                        {widget.visible ? (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Affiché</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Masqué</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section Configuration du Widget Ladder Race (5v5) */}
        <section className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-bold text-white uppercase tracking-wide">
                Configuration Ladder Race (5v5 — Mod O101)
              </h2>
            </div>

            <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => void updateLadderSettings({ scoringMode: 'live' })}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  ladder.scoringMode === 'live'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Score Réel
              </button>
              <button
                type="button"
                onClick={() => void updateLadderSettings({ scoringMode: 'optimistic' })}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  ladder.scoringMode === 'optimistic'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Optimiste (Groupe)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Mon Équipe */}
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-3 space-y-2">
              <div className="text-xs font-bold text-orange-300">Mon équipe</div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Nom d'équipe"
                  value={ladder.myTeamName}
                  onChange={(e) => void updateLadderSettings({ myTeamName: e.target.value })}
                  className="col-span-2 px-2.5 py-1 text-xs rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-orange-400 select-text"
                />
                <input
                  type="text"
                  maxLength={8}
                  placeholder="Badge"
                  value={ladder.myTeamBadge}
                  onChange={(e) => void updateLadderSettings({ myTeamBadge: e.target.value })}
                  className="px-2 py-1 text-xs font-bold uppercase rounded bg-slate-900 border border-slate-700 text-orange-300 focus:outline-none focus:border-orange-400 select-text"
                />
              </div>
              <input
                type="text"
                placeholder="IDs Zwift optionnels (ex: 661851,734168)"
                value={ladder.myTeamRiders}
                onChange={(e) => void updateLadderSettings({ myTeamRiders: e.target.value })}
                className="w-full px-2.5 py-1 text-[11px] font-mono rounded bg-slate-900 border border-slate-800 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-orange-400 select-text"
              />
            </div>

            {/* Équipe Adverse */}
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-3 space-y-2">
              <div className="text-xs font-bold text-emerald-300">Équipe adverse</div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Nom adverse"
                  value={ladder.opponentTeamName}
                  onChange={(e) =>
                    void updateLadderSettings({ opponentTeamName: e.target.value })
                  }
                  className="col-span-2 px-2.5 py-1 text-xs rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-emerald-400 select-text"
                />
                <input
                  type="text"
                  maxLength={8}
                  placeholder="Badge"
                  value={ladder.opponentTeamBadge}
                  onChange={(e) =>
                    void updateLadderSettings({ opponentTeamBadge: e.target.value })
                  }
                  className="px-2 py-1 text-xs font-bold uppercase rounded bg-slate-900 border border-slate-700 text-emerald-300 focus:outline-none focus:border-emerald-400 select-text"
                />
              </div>
              <input
                type="text"
                placeholder="IDs Zwift adverses optionnels (ex: 150437,5251508)"
                value={ladder.opponentTeamRiders}
                onChange={(e) =>
                  void updateLadderSettings({ opponentTeamRiders: e.target.value })
                }
                className="w-full px-2.5 py-1 text-[11px] font-mono rounded bg-slate-900 border border-slate-800 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-400 select-text"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={ladder.showUnassignedNearby}
                onChange={(e) =>
                  void updateLadderSettings({ showUnassignedNearby: e.target.checked })
                }
                className="rounded accent-sky-400 cursor-pointer"
              />
              <span>
                Afficher les coureurs proches (cliquez un badge en mode déverrouillé pour changer
                d’équipe)
              </span>
            </label>

            {(ladder.myTeamRiders.length > 0 || ladder.opponentTeamRiders.length > 0) && (
              <button
                type="button"
                onClick={() =>
                  void updateLadderSettings({ myTeamRiders: '', opponentTeamRiders: '' })
                }
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 border border-slate-700"
              >
                Effacer filtre IDs
              </button>
            )}
          </div>
        </section>

        {/* Section Source de données : Simulateur vs Zwift Live */}
        <section className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-orange-400" />
              <h2 className="text-sm font-bold text-white uppercase tracking-wide">
                Source de données
              </h2>
            </div>

            {isZwiftLive && renderZwiftStatusBadge(zwift)}
          </div>

          {/* Sélecteur Simulateur / Zwift Live */}
          <div className="grid grid-cols-2 gap-2.5 p-1 bg-slate-950/80 border border-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => void setTelemetrySource('mock')}
              className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                !isZwiftLive
                  ? 'bg-sky-500 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-900'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Simulateur</span>
            </button>

            <button
              type="button"
              onClick={() => void setTelemetrySource('zwift')}
              className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                isZwiftLive
                  ? 'bg-orange-500 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-900'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Zwift Live (Companion Libre + Monitor UDP)</span>
            </button>
          </div>

          {/* Panneau Zwift Live : 1. Profil Principal en cache (sans session) + 2. Compte Monitor */}
          {isZwiftLive && (
            <div className="space-y-3.5">
              {zwift.lastError && (
                <div className="rounded-lg bg-rose-500/15 border border-rose-400/40 px-3 py-2 text-xs text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{zwift.lastError}</span>
                </div>
              )}

              {/* BLOC 1 : PROFIL PRINCIPAL EN CACHE (AUCUNE SESSION OAUTH ACTIVE) */}
              <div className="rounded-lg bg-slate-950/75 border border-slate-800 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
                    <UserCheck className="w-4 h-4" />
                    <span>1. Profil du Coureur Suivi (Aucune session active — Companion libre)</span>
                  </div>
                </div>

                {effectiveMainView === 'summary' && zwift.mainProfile && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                    <div className="text-xs text-slate-200 tabular-nums">
                      Coureur suivi :{' '}
                      <strong className="text-white font-bold">
                        {zwift.mainProfile.name}
                      </strong>{' '}
                      <span className="text-slate-300">
                        (ID: <strong className="text-sky-300">{zwift.mainProfile.riderId}</strong> —{' '}
                        <strong className="text-white">{zwift.mainProfile.weightKg} kg</strong> /{' '}
                        <strong className="text-orange-300">{zwift.mainProfile.ftp} W</strong>)
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setMainViewMode('sync')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-sky-200 border border-slate-700 transition-colors"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Re-synchroniser</span>
                      </button>

                      <button
                        type="button"
                        onClick={openManualEditor}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Modifier manuellement</span>
                      </button>
                    </div>
                  </div>
                )}

                {effectiveMainView === 'sync' && (
                  <form onSubmit={(e) => void handleOneShotSyncSubmit(e)} className="space-y-2.5">
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Se connecte une fraction de seconde pour lire votre{' '}
                      <code className="text-slate-200">riderId</code>, votre poids et votre FTP,
                      puis appelle immédiatement le <strong>logout OAuth Zwift</strong> et efface
                      les jetons afin de laisser votre application Zwift Companion 100 % libre.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="email"
                        placeholder="Email du compte principal"
                        value={syncEmail}
                        onChange={(e) => setSyncEmail(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-900 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400 select-text"
                        required
                      />
                      <input
                        type="password"
                        placeholder="Mot de passe principal (non conservé)"
                        value={syncPassword}
                        onChange={(e) => setSyncPassword(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-900 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400 select-text"
                        required
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="submit"
                          disabled={
                            !syncEmail.trim() || !syncPassword || zwift.syncingMainProfile
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:pointer-events-none text-slate-950 transition-colors"
                        >
                          {zwift.syncingMainProfile ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" />
                          )}
                          <span>Synchroniser une fois et déconnecter</span>
                        </button>

                        <button
                          type="button"
                          onClick={openManualEditor}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Saisir manuellement sans connexion</span>
                        </button>
                      </div>

                      {zwift.mainProfile && (
                        <button
                          type="button"
                          onClick={() => setMainViewMode('summary')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs text-slate-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Annuler</span>
                        </button>
                      )}
                    </div>
                  </form>
                )}

                {effectiveMainView === 'manual' && (
                  <form onSubmit={(e) => void handleManualSaveSubmit(e)} className="space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="space-y-1">
                        <label className="block text-[11px] text-slate-400">Nom affiché</label>
                        <input
                          type="text"
                          placeholder="Prénom Nom"
                          value={manualName}
                          onChange={(e) => setManualName(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-400 select-text"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-slate-400">
                          ID Zwift (riderId)
                        </label>
                        <input
                          type="number"
                          min={1}
                          placeholder="ex: 150437"
                          value={manualRiderId}
                          onChange={(e) => setManualRiderId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-400 select-text"
                          required
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-slate-400">Poids (kg)</label>
                        <input
                          type="number"
                          min={35}
                          max={180}
                          step={0.1}
                          value={manualWeightKg}
                          onChange={(e) => setManualWeightKg(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs tabular-nums rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-400 select-text"
                          required
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] text-slate-400">FTP (W)</label>
                        <input
                          type="number"
                          min={60}
                          max={600}
                          step={1}
                          value={manualFtp}
                          onChange={(e) => setManualFtp(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs tabular-nums rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:border-sky-400 select-text"
                          required
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>Enregistrer le profil local</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setMainViewMode(zwift.mainProfile ? 'summary' : 'sync')
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs text-slate-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Annuler</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* BLOC 2 : COMPTE MONITOR (SEULE SESSION PERSISTANTE POUR LE FLUX UDP) */}
              <div className="rounded-lg bg-slate-950/75 border border-slate-800 p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-orange-300">
                  <ShieldCheck className="w-4 h-4" />
                  <span>2. Compte Monitor (Connexion persistante UDP — Spectateur gratuit)</span>
                </div>

                {isMonitorActive ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-slate-300 tabular-nums space-y-0.5">
                        <div>
                          Session Monitor active{' '}
                          {zwift.monitorRiderId && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[11px] text-orange-200 border border-slate-700">
                              Monitor #{zwift.monitorRiderId}
                            </span>
                          )}
                        </div>
                        {zwift.udpServerInfo && (
                          <div className="text-slate-400">
                            Serveur UDP :{' '}
                            <strong className="text-emerald-300">{zwift.udpServerInfo}</strong>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void disconnectMonitor()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                        >
                          <LogOut className="w-3.5 h-3.5 text-rose-400" />
                          <span>Se déconnecter</span>
                        </button>

                        {zwift.hasSavedMonitorCredentials && (
                          <button
                            type="button"
                            onClick={() => void clearMonitorCredentials()}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 border border-slate-800 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Purger Monitor</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {zwift.status === 'waiting_for_rider' && (
                      <p className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-400/25 rounded-md px-3 py-2">
                        Le compte Monitor écoute le monde Zwift. Dès que le coureur suivi (
                        {zwift.mainProfile ? `#${zwift.mainProfile.riderId}` : 'profil principal'})
                        est en piste, le flux UDP démarre automatiquement.
                      </p>
                    )}
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleMonitorLoginSubmit(e)} className="space-y-2.5">
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Seul ce compte secondaire gratuit reste connecté pour écouter le flux UDP en
                      mode spectateur.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="email"
                        placeholder="Email du compte Monitor"
                        value={monitorEmail}
                        onChange={(e) => setMonitorEmail(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-900 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-orange-400 select-text"
                        required
                      />
                      <input
                        type="password"
                        placeholder="Mot de passe Monitor"
                        value={monitorPassword}
                        onChange={(e) => setMonitorPassword(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-900 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-orange-400 select-text"
                        required
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="submit"
                          disabled={!monitorEmail.trim() || !monitorPassword}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-orange-500 hover:bg-orange-400 disabled:opacity-40 disabled:pointer-events-none text-slate-950 transition-colors"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Connecter le Monitor</span>
                        </button>

                        {zwift.hasSavedMonitorCredentials && (
                          <button
                            type="button"
                            onClick={() => void reconnectSavedMonitor()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 transition-colors"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Reprendre session Monitor</span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!zwift.hasSavedMonitorCredentials}
                        onClick={() => {
                          setMonitorPassword('');
                          void clearMonitorCredentials();
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900 hover:bg-rose-500/15 hover:text-rose-300 hover:border-rose-400/40 disabled:opacity-40 disabled:pointer-events-none text-slate-400 border border-slate-800 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Purger identifiants Monitor</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Section Simulateur Zwift (grisée/désactivée lorsque Zwift Live est actif) */}
        <section
          aria-disabled={isZwiftLive}
          className={`rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-4 transition-opacity ${
            isZwiftLive ? 'opacity-45 pointer-events-none' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-bold text-white uppercase tracking-wide">
                Réglages du Simulateur (MockTelemetryProvider)
              </h2>
            </div>
            {isZwiftLive && (
              <span className="text-[11px] font-semibold text-amber-300">
                Désactivé en mode Zwift Live
              </span>
            )}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-300">
              Intensité de l’effort cycliste
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {INTENSITY_OPTIONS.map((opt) => {
                const selected = simulator.intensity === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isZwiftLive}
                    onClick={() => void updateSimulator({ intensity: opt.value })}
                    className={`text-left p-3 rounded-lg border transition-all ${
                      selected
                        ? opt.accent
                        : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-sm font-bold">{opt.label}</div>
                    <div className="text-[11px] opacity-80 mt-0.5">{opt.subtitle}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="weight-input" className="text-xs font-semibold text-slate-300">
                  Poids du coureur (kg)
                </label>
                <div className="flex items-center gap-1">
                  <input
                    id="weight-input"
                    type="number"
                    min={40}
                    max={150}
                    step={1}
                    disabled={isZwiftLive}
                    value={simulator.weightKg}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val) && val >= 40 && val <= 150) {
                        void updateSimulator({ weightKg: val });
                      }
                    }}
                    className="w-16 px-2 py-0.5 text-right text-sm font-bold tabular-nums rounded bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-sky-400"
                  />
                  <span className="text-xs text-slate-400">kg</span>
                </div>
              </div>
              <input
                type="range"
                min={45}
                max={120}
                step={1}
                disabled={isZwiftLive}
                value={simulator.weightKg}
                onChange={(e) => void updateSimulator({ weightKg: Number(e.target.value) })}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>

            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="ftp-input" className="text-xs font-semibold text-slate-300">
                  FTP (Functional Threshold Power)
                </label>
                <div className="flex items-center gap-1">
                  <input
                    id="ftp-input"
                    type="number"
                    min={100}
                    max={550}
                    step={5}
                    disabled={isZwiftLive}
                    value={simulator.ftp}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val) && val >= 100 && val <= 550) {
                        void updateSimulator({ ftp: val });
                      }
                    }}
                    className="w-16 px-2 py-0.5 text-right text-sm font-bold tabular-nums rounded bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-orange-400"
                  />
                  <span className="text-xs text-slate-400">W</span>
                </div>
              </div>
              <input
                type="range"
                min={120}
                max={450}
                step={5}
                disabled={isZwiftLive}
                value={simulator.ftp}
                onChange={(e) => void updateSimulator({ ftp: Number(e.target.value) })}
                className="w-full accent-orange-400 cursor-pointer"
              />
            </div>
          </div>
        </section>

        {/* Statistiques de Session & Aperçu Télémétrie en direct */}
        <section className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-3 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-bold text-white uppercase tracking-wide">
                Session & Aperçu Live ({isZwiftLive ? 'Zwift Live UDP' : 'Simulateur'})
              </h2>
            </div>

            <button
              type="button"
              onClick={() => void handleResetSession()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                sessionResetDone
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                  : 'bg-slate-800 hover:bg-rose-500/20 hover:text-rose-200 hover:border-rose-400/40 text-slate-200 border-slate-700'
              }`}
            >
              {sessionResetDone ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Session réinitialisée !</span>
                </>
              ) : (
                <>
                  <TimerReset className="w-3.5 h-3.5 text-amber-400" />
                  <span>Réinitialiser la session</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>
              3s:{' '}
              <strong className="text-white">
                {telemetry ? `${telemetry.power3s} W` : '--'}
              </strong>
            </span>
            <span>
              NP:{' '}
              <strong className="text-amber-300">
                {telemetry ? `${telemetry.sessionStats.normalizedPower} W` : '--'}
              </strong>
            </span>
            <span>
              Moy:{' '}
              <strong className="text-sky-300">
                {telemetry ? `${telemetry.sessionStats.avgPower} W` : '--'}
              </strong>
            </span>
            <span>
              Max:{' '}
              <strong className="text-orange-300">
                {telemetry ? `${telemetry.sessionStats.maxPower} W` : '--'}
              </strong>
            </span>
            <span>
              Travail:{' '}
              <strong className="text-white">
                {telemetry ? `${telemetry.sessionStats.kj} kJ` : '--'}
              </strong>
            </span>
            <span>
              Draft:{' '}
              <strong className="text-emerald-300">
                {telemetry ? `${telemetry.draftWatts} W (${telemetry.draftPercent}%)` : '--'}
              </strong>
            </span>
            <span>
              FC:{' '}
              <strong className="text-rose-300">
                {telemetry ? `${telemetry.heartRate} bpm` : '--'}
              </strong>
            </span>
            <span>
              Vitesse:{' '}
              <strong className="text-cyan-300">
                {telemetry ? `${telemetry.speed.toFixed(1)} km/h` : '--'}
              </strong>
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
