import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bike } from 'lucide-react';
import type { RiderGroup } from '../../../shared/types';
import { useOverlayControl } from '../../hooks/useOverlayControl';
import { useTelemetry } from '../../hooks/useTelemetry';
import { WidgetFrame } from '../WidgetFrame';

function formatBubbleGap(gapSec: number, isPlayerGroup: boolean): string {
  if (isPlayerGroup || Math.abs(gapSec) < 0.05) {
    return '0.0s';
  }

  const sign = gapSec > 0 ? '+' : '-';
  const abs = Math.abs(gapSec);

  if (abs >= 60) {
    const totalSecs = Math.round(abs);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${sign}${mins}m ${secs.toString().padStart(2, '0')}s`;
  }

  if (abs >= 10) {
    return `${sign}${Math.round(abs)}s`;
  }

  return `${sign}${abs.toFixed(1)}s`;
}

export const GroupsWidget: React.FC = () => {
  const { telemetry, connected } = useTelemetry();
  const { state } = useOverlayControl();
  const locked = state?.locked ?? false;
  const widgetOptions = state?.widgets?.groups?.options;
  const showAvgPower = widgetOptions?.showAvgPower !== false;
  const showAvgSpeed = widgetOptions?.showAvgSpeed !== false;

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const playerBubbleRef = useRef<HTMLDivElement | null>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  const orderedGroups = useMemo<RiderGroup[]>(() => {
    if (!telemetry?.groups) return [];
    return [...telemetry.groups].sort(
      (a, b) => (a.gapSeconds ?? a.gapSec) - (b.gapSeconds ?? b.gapSec)
    );
  }, [telemetry?.groups]);

  // Détecte le débordement horizontal pour activer le fondu latéral et garder le groupe YOU centré
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const updateOverflowAndCenter = (): void => {
      const overflows = container.scrollWidth > container.clientWidth + 2;
      setIsOverflowing(overflows);

      if (overflows && playerBubbleRef.current) {
        const bubble = playerBubbleRef.current;
        const targetScrollLeft =
          bubble.offsetLeft + bubble.offsetWidth / 2 - container.clientWidth / 2;
        container.scrollTo({
          left: Math.max(0, targetScrollLeft),
          behavior: 'smooth',
        });
      }
    };

    updateOverflowAndCenter();

    const observer = new ResizeObserver(() => {
      updateOverflowAndCenter();
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
    };
  }, [orderedGroups]);

  const edgeMaskStyle: React.CSSProperties | undefined = isOverflowing
    ? {
        WebkitMaskImage:
          'linear-gradient(to right, transparent, white 5%, white 95%, transparent)',
        maskImage:
          'linear-gradient(to right, transparent, white 5%, white 95%, transparent)',
      }
    : undefined;

  return (
    <WidgetFrame title="Pelotons (Group Bubbles)" locked={locked} glass={false}>
      <div className="w-full h-full flex items-center justify-center overflow-hidden">
        {!telemetry ? (
          <div className="glass-panel rounded-full px-4 py-2 text-xs text-zinc-400 tracking-wide transition-all duration-300">
            {connected ? 'Calcul des groupes…' : 'En attente du flux…'}
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            style={edgeMaskStyle}
            className="w-full h-full flex items-center overflow-x-auto overflow-y-hidden no-scrollbar px-3 py-2"
          >
            <div className="flex items-center mx-auto shrink-0 transition-all duration-300">
              {orderedGroups.map((group, idx) => {
                const size = group.size ?? group.riderCount;
                const isSolo = size === 1;
                const isPlayerGroup = group.isPlayerGroup ?? group.isMyGroup;
                const gapSeconds = group.gapSeconds ?? group.gapSec;
                const avgPower = group.avgPower ?? 0;
                const avgSpeed = Math.round(group.avgSpeed ?? group.speedKmh ?? 0);
                const primaryLabel =
                  group.label || (isPlayerGroup ? 'YOU' : `G${idx + 1}`);
                const subLabel = group.subLabel;
                const gapLabel = formatBubbleGap(gapSeconds, isPlayerGroup);
                const statParts: string[] = [];
                if (showAvgPower) statParts.push(`${avgPower}W`);
                if (showAvgSpeed) statParts.push(`${avgSpeed}km/h`);
                const statsLabel = statParts.join(' · ');
                const groupMetaLabel = [subLabel, statsLabel].filter(Boolean).join(' · ');

                return (
                  <React.Fragment key={group.id}>
                    {idx > 0 && (
                      <div
                        aria-hidden="true"
                        className="w-5 border-t border-dashed border-white/25 shrink-0 self-center transition-all duration-300"
                      />
                    )}

                    <div
                      ref={isPlayerGroup ? playerBubbleRef : undefined}
                      className={`rounded-2xl px-3.5 py-2 backdrop-blur-md flex items-center gap-3 shrink-0 transition-all duration-300 ${
                        isPlayerGroup
                          ? 'border-2 border-white/80 bg-white/10 shadow-[0_0_15px_rgba(255,255,255,0.15)]'
                          : 'glass-panel bg-zinc-950/65 border border-white/10'
                      }`}
                    >
                      {/* Gauche : Identifiant (YOU, initiales si solo, ou G1/G2…) + métriques discrètes */}
                      <div className="flex flex-col items-start justify-center leading-none">
                        <span
                          className={`font-telemetry tracking-tight text-white leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] ${
                            isPlayerGroup
                              ? 'text-lg font-extrabold tracking-wide'
                              : 'text-lg font-semibold'
                          }`}
                        >
                          {primaryLabel}
                        </span>

                        {!isSolo ? (
                          groupMetaLabel && (
                            <span
                              className={`font-telemetry tabular-nums text-[10px] font-medium leading-none mt-1 whitespace-nowrap ${
                                isPlayerGroup ? 'text-zinc-300' : 'text-zinc-400'
                              }`}
                            >
                              {groupMetaLabel}
                            </span>
                          )
                        ) : (
                          subLabel && (
                            <span className="font-telemetry text-[10px] font-semibold text-zinc-300 uppercase tracking-wider leading-none mt-1">
                              {subLabel}
                            </span>
                          )
                        )}
                      </div>

                      {/* Droite : Effectif (uniquement si size > 1, sinon stats discrètes) + Micro-pilule d'écart */}
                      <div className="flex flex-col items-end justify-center gap-1 leading-none">
                        {!isSolo ? (
                          <div className="flex items-center gap-1">
                            <span
                              className={`tabular-nums text-xs leading-none text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] transition-all duration-300 ${
                                isPlayerGroup ? 'font-bold' : 'font-medium'
                              }`}
                            >
                              {size}
                            </span>
                            <Bike
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isPlayerGroup ? 'text-zinc-200' : 'text-zinc-400'
                              }`}
                            />
                          </div>
                        ) : (
                          statsLabel && (
                            <span
                              className={`font-telemetry tabular-nums text-[10px] font-medium leading-none whitespace-nowrap ${
                                isPlayerGroup ? 'text-zinc-300' : 'text-zinc-400'
                              }`}
                            >
                              {statsLabel}
                            </span>
                          )
                        )}

                        <span
                          className={`text-xs font-mono px-1.5 py-0.5 rounded-md tabular-nums leading-none tracking-tight transition-all duration-300 ${
                            isPlayerGroup
                              ? 'bg-black/50 text-white font-bold border border-white/15'
                              : 'bg-black/40 text-zinc-300'
                          }`}
                        >
                          {gapLabel}
                        </span>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </WidgetFrame>
  );
};
