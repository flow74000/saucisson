import React from 'react';
import { useOverlayControl } from '../../hooks/useOverlayControl';
import { useTelemetry } from '../../hooks/useTelemetry';
import { WidgetFrame } from '../WidgetFrame';

function formatDuration(totalSeconds: number): string {
  const safeSec = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);
  const secs = safeSec % 60;

  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, '0')}:${secs
      .toString()
      .padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

interface RouteMetricItem {
  key: string;
  label: string;
  value: string;
  unit?: string;
  accentClass?: string;
}

export const RouteInfoWidget: React.FC = () => {
  const { telemetry } = useTelemetry();
  const { state } = useOverlayControl();

  const locked = state?.locked ?? false;
  const widgetOptions = state?.widgets?.['route-info']?.options;
  const showRouteName = widgetOptions?.showRouteName !== false;
  const showElapsedTime = widgetOptions?.showElapsedTime !== false;
  const showRemaining = widgetOptions?.showRemaining !== false;
  const showElevationGain = widgetOptions?.showElevationGain !== false;
  const showEta = widgetOptions?.showEta !== false;
  const showProgressBar = widgetOptions?.showProgressBar !== false;

  const routeInfo = telemetry?.routeInfo;
  const routeName = routeInfo?.routeName || 'Sortie libre';
  const elapsedTimeSec = routeInfo?.elapsedTimeSec ?? telemetry?.sessionStats.elapsedSec ?? 0;
  const distanceKm = routeInfo?.distanceKm ?? telemetry?.sessionStats.distanceKm ?? 0;
  const totalDistanceKm = routeInfo?.totalDistanceKm ?? null;
  const remainingDistanceKm = routeInfo?.remainingDistanceKm ?? null;
  const elevationGainM =
    routeInfo?.elevationGainM ?? telemetry?.sessionStats.elevationGainM ?? 0;
  const etaSec = routeInfo?.etaSec ?? null;

  const hasProgress = totalDistanceKm !== null && totalDistanceKm > 0;
  const progressPct = hasProgress
    ? Math.min(100, Math.max(0, (distanceKm / totalDistanceKm) * 100))
    : 0;

  const metrics: RouteMetricItem[] = [
    {
      key: 'distance',
      label: 'DIST',
      value: telemetry ? distanceKm.toFixed(1) : '--',
      unit: 'km',
      accentClass: 'text-white',
    },
  ];

  if (showRemaining) {
    metrics.push({
      key: 'remaining',
      label: 'RESTANT',
      value:
        telemetry && remainingDistanceKm !== null
          ? remainingDistanceKm.toFixed(1)
          : '—',
      unit: telemetry && remainingDistanceKm !== null ? 'km' : undefined,
      accentClass:
        telemetry && remainingDistanceKm !== null ? 'text-cyan-300' : 'text-zinc-500',
    });
  }

  if (showElevationGain) {
    metrics.push({
      key: 'elevation',
      label: 'D+',
      value: telemetry ? String(Math.round(elevationGainM)) : '--',
      unit: 'm',
      accentClass: 'text-white',
    });
  }

  if (showEta && etaSec !== null) {
    metrics.push({
      key: 'eta',
      label: 'ETA',
      value: telemetry ? formatDuration(etaSec) : '--:--',
      accentClass: 'text-zinc-100',
    });
  }

  const showTopRow = showRouteName || showElapsedTime;

  return (
    <WidgetFrame title="Infos Parcours" locked={locked} glass={false}>
      <div className="relative w-full h-full glass-panel rounded-2xl overflow-hidden flex flex-col justify-between px-4 py-1.5 transition-all duration-300">
        {/* Ligne supérieure : nom du parcours à gauche, temps écoulé à droite */}
        {showTopRow && (
          <div className="relative z-10 flex items-center justify-between gap-3 min-w-0 leading-none pt-0.5">
            {showRouteName ? (
              <span
                title={routeName}
                className="text-[10px] uppercase tracking-[0.15em] font-semibold text-zinc-300 truncate min-w-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
              >
                {routeName}
              </span>
            ) : (
              <span />
            )}

            {showElapsedTime && (
              <span className="font-telemetry tabular-nums text-xs font-bold text-zinc-200 tracking-wide shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                {telemetry ? formatDuration(elapsedTimeSec) : '--:--'}
              </span>
            )}
          </div>
        )}

        {/* Ligne principale : Distance, Restant, D+, ETA séparés par de fins filets */}
        <div
          className={`relative z-10 flex-1 flex items-center justify-between gap-2 min-w-0 ${
            showTopRow ? 'pb-0.5' : ''
          }`}
        >
          {metrics.map((item, idx) => (
            <React.Fragment key={item.key}>
              {idx > 0 && (
                <div
                  aria-hidden="true"
                  className="w-px h-5 bg-white/10 shrink-0 self-center"
                />
              )}

              <div className="flex-1 min-w-0 flex items-baseline justify-center gap-1.5">
                <span className="text-[10px] uppercase tracking-[0.15em] font-medium text-zinc-400 shrink-0">
                  {item.label}
                </span>
                <div className="flex items-baseline gap-0.5 min-w-0">
                  <span
                    className={`font-telemetry tabular-nums text-xl font-extrabold tracking-tight leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] ${
                      item.accentClass ?? 'text-white'
                    }`}
                  >
                    {item.value}
                  </span>
                  {item.unit && (
                    <span className="text-[10px] font-medium text-zinc-400">
                      {item.unit}
                    </span>
                  )}
                </div>
              </div>
            </React.Fragment>
          ))}
        </div>

        {/* Micro-barre de progression 2px en bas du widget (masquée en sortie libre) */}
        {showProgressBar && hasProgress && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 inset-x-0 h-[2px] bg-white/10"
          >
            <div
              style={{ width: `${progressPct.toFixed(1)}%` }}
              className="h-full bg-gradient-to-r from-white/90 to-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.65)] transition-all duration-300"
            />
          </div>
        )}
      </div>
    </WidgetFrame>
  );
};
