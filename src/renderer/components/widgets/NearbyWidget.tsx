import React from 'react';
import type { NearbyRider, PowerSmoothing, PowerZone } from '../../../shared/types';
import { useTelemetry } from '../../hooks/useTelemetry';
import { useOverlayControl } from '../../hooks/useOverlayControl';
import { WidgetFrame } from '../WidgetFrame';

interface ZoneBarStyle {
  barClass: string;
  textClass: string;
}

const ZONE_BAR_STYLES: Record<PowerZone, ZoneBarStyle> = {
  Z1: {
    barClass: 'bg-slate-400',
    textClass: 'text-slate-300',
  },
  Z2: {
    barClass: 'bg-sky-400',
    textClass: 'text-sky-400',
  },
  Z3: {
    barClass: 'bg-emerald-400',
    textClass: 'text-emerald-400',
  },
  Z4: {
    barClass: 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.45)]',
    textClass: 'text-amber-300',
  },
  Z5: {
    barClass: 'bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.6)]',
    textClass: 'text-orange-400',
  },
  Z6: {
    barClass: 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.8)]',
    textClass: 'text-rose-400',
  },
};

function formatGap(gap: number): string {
  if (Math.abs(gap) < 0.05) {
    return '0.0s';
  }
  const sign = gap > 0 ? '+' : '';
  return `${sign}${gap.toFixed(1)}s`;
}

function formatShortRiderName(rawName: string): string {
  const clean = rawName.trim();
  if (!clean) return 'Rider';
  if (clean.startsWith('Coureur #')) {
    return clean.replace('Coureur ', '');
  }
  const parts = clean.split(/\s+/);
  if (parts.length < 2) {
    return clean;
  }
  const first = parts[0];
  const last = parts.slice(1).join(' ');
  if (first.endsWith('.')) {
    return `${first} ${last}`;
  }
  return `${first.charAt(0).toUpperCase()}. ${last}`;
}

function estimateRiderZoneFromWkg(wkg: number): PowerZone {
  if (wkg < 1.8) return 'Z1';
  if (wkg < 2.6) return 'Z2';
  if (wkg < 3.3) return 'Z3';
  if (wkg < 4.1) return 'Z4';
  if (wkg < 5.0) return 'Z5';
  return 'Z6';
}

function computeSelfZone(power: number, ftp: number): PowerZone {
  const ratio = power / Math.max(1, ftp);
  if (ratio < 0.55) return 'Z1';
  if (ratio < 0.75) return 'Z2';
  if (ratio < 0.9) return 'Z3';
  if (ratio < 1.05) return 'Z4';
  if (ratio < 1.2) return 'Z5';
  return 'Z6';
}

export const NearbyWidget: React.FC = () => {
  const { telemetry, connected } = useTelemetry();
  const { state } = useOverlayControl();
  const locked = state?.locked ?? false;
  const widgetOptions = state?.widgets?.nearby?.options;
  const showTeamTag = widgetOptions?.showTeamTag !== false;
  const showWkg = widgetOptions?.showWkg !== false;
  const showZoneBar = widgetOptions?.showZoneBar !== false;

  const smoothing: PowerSmoothing =
    telemetry?.powerSmoothing ?? state?.powerSmoothing ?? '3s';

  const selfPower = telemetry
    ? smoothing === '1s'
      ? telemetry.power
      : telemetry.power3s
    : 0;

  const selfWkg = telemetry
    ? selfPower / Math.max(35, telemetry.weightKg)
    : 0;

  const selfZone: PowerZone = telemetry
    ? computeSelfZone(selfPower, telemetry.ftp)
    : 'Z1';

  const selfZoneStyle = ZONE_BAR_STYLES[selfZone];
  const selfTag = state?.ladder?.myTeamBadge?.trim() || '';

  const riders: NearbyRider[] = telemetry?.nearbyRiders ?? [];
  const aheadRiders = riders.filter((r) => r.gap < 0);
  const behindRiders = riders.filter((r) => r.gap >= 0);

  return (
    <WidgetFrame title="Nearby Strip" locked={locked} glass={false}>
      <div
        style={{
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent, white 10%, white 90%, transparent)',
          maskImage:
            'linear-gradient(to bottom, transparent, white 10%, white 90%, transparent)',
        }}
        className="w-full h-full glass-panel rounded-2xl nearby-strip-mask overflow-hidden flex flex-col px-2.5 py-4 transition-all duration-300"
      >
        {!telemetry ? (
          <div className="flex-1 flex items-center justify-center text-[11px] tracking-wide text-zinc-400">
            {connected ? ' Télémétrie…' : 'En attente du flux…'}
          </div>
        ) : (
          <div className="w-full my-auto max-h-full overflow-y-auto no-scrollbar flex flex-col gap-0.5">
            {aheadRiders.map((rider) => (
              <RiderStripRow
                key={rider.id}
                rider={rider}
                showTeamTag={showTeamTag}
                showWkg={showWkg}
                showZoneBar={showZoneBar}
              />
            ))}

            {/* Ligne d'ancrage du Joueur (YOU) */}
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 my-0.5 bg-white/10 rounded-lg shadow-sm border-l-2 border-white transition-all duration-300">
              {/* Écart 0.0s en gras */}
              <span className="w-11 shrink-0 text-xs font-mono font-bold tracking-tighter text-white tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                0.0s
              </span>

              {/* Identité YOU */}
              <div className="flex-1 min-w-0 flex items-baseline pr-1">
                <span className="text-xs font-bold tracking-wide text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                  YOU
                </span>
                {showTeamTag && selfTag && (
                  <span className="text-[10px] font-normal text-zinc-300/80 ml-1 shrink-0">
                    [{selfTag}]
                  </span>
                )}
              </div>

              {/* Intensité active + micro-barre verticale 3px de zone FTP */}
              {(showWkg || showZoneBar) && (
                <div className="flex items-center gap-2 shrink-0">
                  {showWkg && (
                    <div className="flex items-baseline gap-0.5">
                      <span
                        className={`font-telemetry tabular-nums text-sm font-extrabold tracking-tight leading-none transition-colors duration-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] ${selfZoneStyle.textClass}`}
                      >
                        {selfWkg.toFixed(1)}
                      </span>
                      <span className="text-[9px] font-medium text-zinc-400 lowercase">
                        w/kg
                      </span>
                    </div>
                  )}
                  {showZoneBar && (
                    <span
                      aria-hidden="true"
                      title={`Zone ${selfZone}`}
                      className={`w-[3px] h-4 rounded-full shrink-0 transition-all duration-300 ${selfZoneStyle.barClass}`}
                    />
                  )}
                </div>
              )}
            </div>

            {behindRiders.map((rider) => (
              <RiderStripRow
                key={rider.id}
                rider={rider}
                showTeamTag={showTeamTag}
                showWkg={showWkg}
                showZoneBar={showZoneBar}
              />
            ))}
          </div>
        )}
      </div>
    </WidgetFrame>
  );
};

interface RiderStripRowProps {
  rider: NearbyRider;
  showTeamTag: boolean;
  showWkg: boolean;
  showZoneBar: boolean;
}

const RiderStripRow: React.FC<RiderStripRowProps> = ({
  rider,
  showTeamTag,
  showWkg,
  showZoneBar,
}) => {
  const zone = estimateRiderZoneFromWkg(rider.wkg);
  const zoneStyle = ZONE_BAR_STYLES[zone];
  const shortName = formatShortRiderName(rider.name);
  const cleanTeam = rider.team.trim();

  return (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-md transition-all duration-300">
      {/* Écart à gauche */}
      <span className="w-11 shrink-0 text-xs font-mono tracking-tighter text-zinc-400 tabular-nums">
        {formatGap(rider.gap)}
      </span>

      {/* Identité au centre : Prénom initialisé + Nom tronqué + [TAG] */}
      <div className="flex-1 min-w-0 flex items-baseline pr-1">
        <span className="text-xs text-zinc-300 font-medium truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
          {shortName}
        </span>
        {showTeamTag && cleanTeam && (
          <span className="text-[10px] text-zinc-500 font-normal tracking-tight ml-1 shrink-0">
            [{cleanTeam}]
          </span>
        )}
      </div>

      {/* Intensité à droite : W/kg + micro-barre verticale 3px colorée Z1-Z6 */}
      {(showWkg || showZoneBar) && (
        <div className="flex items-center gap-2 shrink-0">
          {showWkg && (
            <div className="flex items-baseline gap-0.5">
              <span className="font-telemetry tabular-nums text-sm font-semibold text-zinc-200 tracking-tight leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                {rider.wkg.toFixed(1)}
              </span>
              <span className="text-[9px] font-normal text-zinc-500 lowercase">w/kg</span>
            </div>
          )}
          {showZoneBar && (
            <span
              aria-hidden="true"
              title={`Effort ${zone}`}
              className={`w-[3px] h-3.5 rounded-full shrink-0 transition-all duration-300 ${zoneStyle.barClass}`}
            />
          )}
        </div>
      )}
    </div>
  );
};
