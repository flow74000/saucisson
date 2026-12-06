import React, { useId, useMemo } from 'react';
import type { PowerHistoryPoint, PowerSmoothing, PowerZone } from '../../../shared/types';
import { useTelemetry } from '../../hooks/useTelemetry';
import { useOverlayControl } from '../../hooks/useOverlayControl';
import { WidgetFrame } from '../WidgetFrame';

interface ZoneStyle {
  text: string;
  accentBg: string;
  accentGlow: string;
  strokeHex: string;
}

const ZONE_STYLES: Record<PowerZone, ZoneStyle> = {
  Z1: {
    text: 'text-slate-300',
    accentBg: 'bg-slate-400',
    accentGlow: 'shadow-[0_0_10px_rgba(148,163,184,0.55)]',
    strokeHex: '#94a3b8',
  },
  Z2: {
    text: 'text-sky-400',
    accentBg: 'bg-sky-400',
    accentGlow: 'shadow-[0_0_12px_rgba(56,189,248,0.65)]',
    strokeHex: '#38bdf8',
  },
  Z3: {
    text: 'text-emerald-400',
    accentBg: 'bg-emerald-400',
    accentGlow: 'shadow-[0_0_12px_rgba(52,211,153,0.65)]',
    strokeHex: '#34d399',
  },
  Z4: {
    text: 'text-amber-400',
    accentBg: 'bg-amber-400',
    accentGlow: 'shadow-[0_0_14px_rgba(251,191,36,0.75)]',
    strokeHex: '#fbbf24',
  },
  Z5: {
    text: 'text-orange-400',
    accentBg: 'bg-orange-500',
    accentGlow: 'shadow-[0_0_14px_rgba(249,115,22,0.8)]',
    strokeHex: '#f97316',
  },
  Z6: {
    text: 'text-rose-400',
    accentBg: 'bg-rose-500',
    accentGlow: 'shadow-[0_0_16px_rgba(244,63,94,0.85)]',
    strokeHex: '#f43f5e',
  },
};

const SPARK_WIDTH = 600;
const SPARK_HEIGHT = 80;
const MAX_HISTORY_POINTS = 60;

function computeZoneFromPower(power: number, ftp: number): PowerZone {
  const ratio = power / Math.max(1, ftp);
  if (ratio < 0.55) return 'Z1';
  if (ratio < 0.75) return 'Z2';
  if (ratio < 0.9) return 'Z3';
  if (ratio < 1.05) return 'Z4';
  if (ratio < 1.2) return 'Z5';
  return 'Z6';
}

function buildSmoothSparkline(
  history: PowerHistoryPoint[],
  ftp: number
): { linePath: string; areaPath: string } | null {
  const recent = history.slice(-MAX_HISTORY_POINTS);
  if (recent.length < 2) {
    return null;
  }

  let maxPower = Math.round(ftp * 1.35);
  for (const pt of recent) {
    if (pt.power > maxPower) {
      maxPower = pt.power;
    }
  }
  const ceiling = Math.max(220, maxPower);
  const startOffset = MAX_HISTORY_POINTS - recent.length;
  const stepX = SPARK_WIDTH / (MAX_HISTORY_POINTS - 1);

  const coords = recent.map((pt, idx) => {
    const slot = startOffset + idx;
    const x = slot * stepX;
    const norm = Math.min(1, Math.max(0.04, pt.power / ceiling));
    const y = SPARK_HEIGHT - 4 - norm * (SPARK_HEIGHT - 14);
    return { x, y };
  });

  let line = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const curr = coords[i];
    const next = coords[i + 1];
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    line += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = coords[coords.length - 1];
  line += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;

  const area = `${line} L ${last.x.toFixed(1)} ${SPARK_HEIGHT} L ${coords[0].x.toFixed(1)} ${SPARK_HEIGHT} Z`;
  return { linePath: line, areaPath: area };
}

export const PowerWidget: React.FC = () => {
  const { telemetry } = useTelemetry();
  const { state } = useOverlayControl();
  const gradientId = useId();
  const locked = state?.locked ?? false;
  const widgetOptions = state?.widgets?.power?.options;
  const showWkg = widgetOptions?.showWkg !== false;
  const showHeartRate = widgetOptions?.showHeartRate !== false;
  const showCadence = widgetOptions?.showCadence !== false;
  const showSpeed = widgetOptions?.showSpeed !== false;
  const showDraft = widgetOptions?.showDraft !== false;
  const showSparkline = widgetOptions?.showSparkline !== false;

  const smoothing: PowerSmoothing =
    telemetry?.powerSmoothing ?? state?.powerSmoothing ?? '3s';

  const displayedPower = telemetry
    ? smoothing === '1s'
      ? telemetry.power
      : telemetry.power3s
    : null;

  const displayedWkg =
    telemetry && displayedPower !== null
      ? displayedPower / Math.max(35, telemetry.weightKg)
      : null;

  const zone: PowerZone =
    telemetry && displayedPower !== null
      ? computeZoneFromPower(displayedPower, telemetry.ftp)
      : 'Z1';

  const zoneStyle = ZONE_STYLES[zone];
  const draftWatts = telemetry ? Math.max(0, Math.round(telemetry.draftWatts)) : 0;
  const draftPercent = telemetry
    ? Math.max(0, Math.min(100, Math.round(telemetry.draftPercent)))
    : 0;
  const hasActiveDraft = draftWatts > 0 || draftPercent > 0;
  const hasRightMetrics = showHeartRate || showCadence || showSpeed || showDraft;

  const sparkline = useMemo(
    () =>
      showSparkline
        ? buildSmoothSparkline(telemetry?.powerHistory ?? [], telemetry?.ftp ?? 280)
        : null,
    [showSparkline, telemetry?.powerHistory, telemetry?.ftp]
  );

  return (
    <WidgetFrame title="Power Pill" locked={locked} glass={false}>
      <div
        className={`relative w-full h-full glass-panel rounded-2xl overflow-hidden flex items-center ${
          hasRightMetrics ? 'justify-between' : 'justify-center'
        } px-5 py-2.5 transition-all duration-300`}
      >
        {/* Filet supérieur de 2px coloré selon la zone FTP avec halo discret */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 inset-x-0 h-[2px] transition-all duration-300 ${zoneStyle.accentBg} ${zoneStyle.accentGlow}`}
        />

        {/* Micro-graphe SVG subtil des 60 dernières secondes en arrière-plan (~15% d'opacité) */}
        {showSparkline && sparkline && (
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-[72%] opacity-15"
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={zoneStyle.strokeHex} stopOpacity="0.65" />
                <stop offset="100%" stopColor={zoneStyle.strokeHex} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path
              d={sparkline.areaPath}
              fill={`url(#${gradientId})`}
              className="transition-all duration-300"
            />
            <path
              d={sparkline.linePath}
              fill="none"
              stroke={zoneStyle.strokeHex}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="transition-all duration-300"
            />
          </svg>
        )}

        {/* Bloc principal à gauche : Watts + W/kg */}
        <div className="relative z-10 flex items-center gap-3.5 shrink-0">
          <div className="flex items-baseline gap-1">
            <span className="font-telemetry tabular-nums text-5xl font-extrabold text-white tracking-tight leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
              {displayedPower !== null ? displayedPower : '---'}
            </span>
            <span
              title={`Lissage ${smoothing}`}
              className="text-xs text-zinc-500 font-normal uppercase tracking-wider"
            >
              W
            </span>
          </div>

          {showWkg && (
            <div className="flex flex-col items-start justify-center leading-none">
              <span
                className={`font-telemetry tabular-nums text-2xl font-bold tracking-tight leading-none transition-colors duration-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] ${zoneStyle.text}`}
              >
                {displayedWkg !== null ? displayedWkg.toFixed(1) : '-.-'}
              </span>
              <span className="text-[9px] font-medium uppercase tracking-wider text-zinc-500 mt-0.5">
                W/kg
              </span>
            </div>
          )}
        </div>

        {/* Séparateur vertical ultra-fin + données secondaires */}
        {hasRightMetrics && (
          <>
            <div
              aria-hidden="true"
              className="relative z-10 w-px h-8 bg-white/10 mx-4 self-center shrink-0"
            />

            {/* Données secondaires à droite : FC, Cadence, Vitesse & Pilule Draft (>5W) */}
            <div className="relative z-10 flex-1 min-w-0 flex items-center justify-end gap-4 sm:gap-5">
              {/* FC (BPM) avec point rouge palpitant */}
              {showHeartRate && (
                <div className="flex flex-col items-end leading-none shrink-0">
                  <div className="flex items-center gap-1.5">
                    <span className="relative flex h-1.5 w-1.5 shrink-0">
                      {telemetry && telemetry.heartRate > 0 && (
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                      )}
                      <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-500" />
                    </span>
                    <span className="font-telemetry tabular-nums text-2xl font-bold text-white tracking-tight leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                      {telemetry && telemetry.heartRate > 0 ? telemetry.heartRate : '--'}
                    </span>
                  </div>
                  <span className="text-[9px] font-medium uppercase tracking-wider text-zinc-500 mt-0.5">
                    BPM
                  </span>
                </div>
              )}

              {/* Cadence (RPM) */}
              {showCadence && (
                <div className="flex flex-col items-end leading-none shrink-0">
                  <span className="font-telemetry tabular-nums text-2xl font-bold text-white tracking-tight leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                    {telemetry ? telemetry.cadence : '--'}
                  </span>
                  <span className="text-[9px] font-medium uppercase tracking-wider text-zinc-500 mt-0.5">
                    RPM
                  </span>
                </div>
              )}

              {/* Vitesse (KM/H) */}
              {showSpeed && (
                <div className="flex flex-col items-end leading-none shrink-0">
                  <span className="font-telemetry tabular-nums text-2xl font-bold text-white tracking-tight leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                    {telemetry ? telemetry.speed.toFixed(1) : '--'}
                  </span>
                  <span className="text-[9px] font-medium uppercase tracking-wider text-zinc-500 mt-0.5">
                    KM/H
                  </span>
                </div>
              )}

              {/* Pilule compacte de Draft (% + Watts économisés) */}
              {showDraft && (
                <span
                  title="Avantage d'aspiration (Draft)"
                  className={`font-telemetry tabular-nums rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-tight shrink-0 transition-all duration-300 ${
                    hasActiveDraft
                      ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 shadow-[0_0_10px_rgba(34,211,238,0.15)]'
                      : 'bg-white/[0.03] text-zinc-500 border border-white/10 opacity-50'
                  }`}
                >
                  {draftPercent}% · +{draftWatts}W
                </span>
              )}
            </div>
          </>
        )}
      </div>
    </WidgetFrame>
  );
};
