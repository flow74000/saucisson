import React, { useMemo } from 'react';
import { Gauge, Heart, Zap } from 'lucide-react';
import type { LadderSettings } from '../../../shared/types';
import { useOverlayControl } from '../../hooks/useOverlayControl';
import { useTelemetry } from '../../hooks/useTelemetry';
import { WidgetFrame } from '../WidgetFrame';

type TeamSide = 'my' | 'opp';

interface MatchRider {
  id: string;
  name: string;
  gap: number;
  power: number;
  heartRate: number;
  wkg: number;
  speed: number;
  draft: number;
  side: TeamSide;
  badgeText: string;
  isSelf: boolean;
}

interface TacticalGroup {
  id: string;
  title: string;
  gapFromLeadSec: number;
  avgSpeedKmh: number;
  /** -2 / -1 = ce groupe est plus rapide que le nôtre (rouge), +1 / +2 = notre groupe revient (vert) */
  speedDeltaLevel: -2 | -1 | 0 | 1 | 2;
  startIndex: number;
  riders: Array<MatchRider & { points: number }>;
}

const FALLBACK_LADDER_SETTINGS: LadderSettings = {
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

function parseIdSet(csv: string): Set<string> {
  return new Set(
    csv
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
  );
}

function serializeIdSet(ids: Set<string>): string {
  return Array.from(ids).join(',');
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(3, maxLen - 1)).trimEnd()}…`;
}

/** Seuils de couleur W/kg fidèles au mod O101 (<5 blanc, >=5 orange, >=8 rouge, >=11 violet) */
function getO101WkgColor(wkg: number): string {
  if (wkg >= 11.0) return 'text-purple-400';
  if (wkg >= 8.0) return 'text-rose-500';
  if (wkg >= 5.0) return 'text-orange-400';
  return 'text-white';
}

function formatGroupGap(seconds: number): string {
  const abs = Math.max(0, Math.round(seconds));
  if (abs >= 60) {
    const mins = Math.floor(abs / 60);
    const rem = abs % 60;
    return `${mins}m${rem.toString().padStart(2, '0')}`;
  }
  return `${abs}s`;
}

const SpeedDeltaIndicator: React.FC<{ level: -2 | -1 | 0 | 1 | 2 }> = ({ level }) => {
  if (level === 0) {
    return <span className="w-2 shrink-0" />;
  }
  const isFaster = level > 0;
  const count = Math.abs(level);
  const barClass = isFaster ? 'bg-emerald-400' : 'bg-rose-500';

  return (
    <span
      className="w-2 shrink-0 flex flex-col justify-center gap-0.5"
      title={
        isFaster
          ? 'Votre groupe roule plus vite que ce groupe'
          : 'Ce groupe roule plus vite que le vôtre'
      }
    >
      {Array.from({ length: count }).map((_, idx) => (
        <span key={idx} className={`block w-2 h-0.5 rounded-full ${barClass}`} />
      ))}
    </span>
  );
};

export const LadderWidget: React.FC = () => {
  const { telemetry, connected } = useTelemetry();
  const { state, updateLadderSettings } = useOverlayControl();

  const locked = state?.locked ?? false;
  const settings = state?.ladder ?? FALLBACK_LADDER_SETTINGS;
  const selfProfile = state?.zwift.mainProfile ?? null;

  const selfDisplayName = useMemo(() => {
    if (state?.telemetrySource === 'zwift' && selfProfile) {
      const parts = selfProfile.name.trim().split(/\s+/);
      if (parts.length >= 2) {
        return `${parts[0].charAt(0)}. ${parts.slice(1).join(' ')}`;
      }
      return selfProfile.name;
    }
    return 'Vous';
  }, [state?.telemetrySource, selfProfile]);

  const selfId =
    state?.telemetrySource === 'zwift' && selfProfile
      ? String(selfProfile.riderId)
      : 'self';

  const handleToggleRiderTeam = (rider: MatchRider): void => {
    if (locked || rider.isSelf) {
      return;
    }
    const mySet = parseIdSet(settings.myTeamRiders);
    const oppSet = parseIdSet(settings.opponentTeamRiders);

    if (rider.side === 'my') {
      mySet.delete(rider.id);
      oppSet.add(rider.id);
    } else {
      oppSet.delete(rider.id);
      mySet.add(rider.id);
    }

    void updateLadderSettings({
      myTeamRiders: serializeIdSet(mySet),
      opponentTeamRiders: serializeIdSet(oppSet),
    });
  };

  const matchData = useMemo(() => {
    if (!telemetry) {
      return null;
    }

    const myManualIds = parseIdSet(settings.myTeamRiders);
    const oppManualIds = parseIdSet(settings.opponentTeamRiders);
    const hasManualFilter = myManualIds.size > 0 || oppManualIds.size > 0;
    const normalizedMyBadge = settings.myTeamBadge.trim().toUpperCase();

    const selfEntry: MatchRider = {
      id: selfId,
      name: selfDisplayName,
      gap: 0,
      power: telemetry.power3s,
      heartRate: telemetry.heartRate,
      wkg: telemetry.wkg,
      speed: telemetry.speed,
      draft: telemetry.draft,
      side: 'my',
      badgeText: settings.myTeamBadge || 'MY',
      isSelf: true,
    };

    const candidateRiders: MatchRider[] = [];
    for (const nr of telemetry.nearbyRiders) {
      let side: TeamSide | null = null;

      if (myManualIds.has(nr.id)) {
        side = 'my';
      } else if (oppManualIds.has(nr.id)) {
        side = 'opp';
      } else if (!hasManualFilter || settings.showUnassignedNearby) {
        const riderTeamUpper = nr.team.trim().toUpperCase();
        side =
          normalizedMyBadge.length > 0 && riderTeamUpper === normalizedMyBadge
            ? 'my'
            : 'opp';
      }

      if (!side) {
        continue;
      }

      candidateRiders.push({
        id: nr.id,
        name: nr.name,
        gap: nr.gap,
        power: nr.power,
        heartRate: nr.heartRate,
        wkg: nr.wkg,
        speed: nr.speed,
        draft: nr.draft,
        side,
        badgeText:
          side === 'my'
            ? settings.myTeamBadge || nr.team || 'MY'
            : settings.opponentTeamBadge || nr.team || 'OPP',
        isSelf: false,
      });
    }

    // Format Club Ladder 5v5 : retient les 9 coureurs les plus proches + le joueur (= 10 coureurs, 55 pts au total)
    const selectedOthers = hasManualFilter
      ? candidateRiders
      : [...candidateRiders]
          .sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap))
          .slice(0, 9);

    const allOrdered = [selfEntry, ...selectedOthers].sort((a, b) => a.gap - b.gap);
    const totalRiders = allOrdered.length;

    // Découpage tactique en groupes (cassure si deltaGap > 1.15s sans draft ou > 1.8s)
    const rawGroups: MatchRider[][] = [];
    for (const rider of allOrdered) {
      const currentGroup = rawGroups[rawGroups.length - 1];
      if (!currentGroup) {
        rawGroups.push([rider]);
        continue;
      }
      const prevRider = currentGroup[currentGroup.length - 1];
      const deltaGap = rider.gap - prevRider.gap;
      const isBroken = (deltaGap > 1.15 && rider.draft <= 5) || deltaGap > 1.85;
      if (isBroken) {
        rawGroups.push([rider]);
      } else {
        currentGroup.push(rider);
      }
    }

    // Recherche de la vitesse du groupe contenant le joueur pour calculer Speed Delta
    let selfGroupAvgSpeed = telemetry.speed;
    for (const grp of rawGroups) {
      if (grp.some((r) => r.isSelf)) {
        selfGroupAvgSpeed =
          grp.reduce((sum, r) => sum + r.speed, 0) / Math.max(1, grp.length);
        break;
      }
    }

    const leadGapRef = allOrdered[0]?.gap ?? 0;
    let runningIndex = 0;
    let myTotalScore = 0;
    let oppTotalScore = 0;

    const groups: TacticalGroup[] = rawGroups.map((grpRiders, groupIdx) => {
      const startIndex = runningIndex;
      runningIndex += grpRiders.length;

      const avgSpeed =
        grpRiders.reduce((sum, r) => sum + r.speed, 0) / Math.max(1, grpRiders.length);

      // Calcul des points (Live = position instantanée, Optimistic = meilleurs rangs du groupe pour Mon équipe)
      const pointsByRiderId = new Map<string, number>();
      if (settings.scoringMode === 'optimistic') {
        const myInGroup = grpRiders.filter((r) => r.side === 'my');
        const oppInGroup = grpRiders.filter((r) => r.side === 'opp');
        let rankCursor = startIndex;
        for (const r of myInGroup) {
          pointsByRiderId.set(r.id, Math.max(1, totalRiders - rankCursor));
          rankCursor += 1;
        }
        for (const r of oppInGroup) {
          pointsByRiderId.set(r.id, Math.max(1, totalRiders - rankCursor));
          rankCursor += 1;
        }
      } else {
        grpRiders.forEach((r, idxInGrp) => {
          pointsByRiderId.set(r.id, Math.max(1, totalRiders - (startIndex + idxInGrp)));
        });
      }

      const scoredRiders = grpRiders.map((r) => {
        const pts = pointsByRiderId.get(r.id) ?? 0;
        if (r.side === 'my') myTotalScore += pts;
        else oppTotalScore += pts;
        return { ...r, points: pts };
      });

      const speedDiff = selfGroupAvgSpeed - avgSpeed;
      let speedDeltaLevel: -2 | -1 | 0 | 1 | 2 = 0;
      const containsSelf = grpRiders.some((r) => r.isSelf);
      if (!containsSelf) {
        if (speedDiff >= 3.5) speedDeltaLevel = 2;
        else if (speedDiff >= 1.4) speedDeltaLevel = 1;
        else if (speedDiff <= -3.5) speedDeltaLevel = -2;
        else if (speedDiff <= -1.4) speedDeltaLevel = -1;
      }

      let title: string;
      if (grpRiders.length === 1) {
        title = groupIdx === 0 ? 'Leader' : groupIdx === 1 ? 'Chaser' : 'Rider';
      } else {
        title =
          groupIdx === 0
            ? 'Leading group'
            : groupIdx === 1
              ? 'Chasing group'
              : `Group ${groupIdx + 1}`;
      }

      return {
        id: `grp-${groupIdx}`,
        title,
        gapFromLeadSec: Math.max(0, grpRiders[0].gap - leadGapRef),
        avgSpeedKmh: Math.round(avgSpeed),
        speedDeltaLevel,
        startIndex,
        riders: scoredRiders,
      };
    });

    return {
      myTotalScore,
      oppTotalScore,
      groups,
    };
  }, [telemetry, settings, selfId, selfDisplayName]);

  const myHeader = truncateText(
    settings.myTeamName || 'Mon Équipe',
    settings.teamNameMaxLength || 15
  );
  const oppHeader = truncateText(
    settings.opponentTeamName || 'Adversaire',
    settings.teamNameMaxLength || 15
  );

  const myWinning = (matchData?.myTotalScore ?? 0) >= (matchData?.oppTotalScore ?? 0);

  return (
    <WidgetFrame title="Ladder Race (5v5)" locked={locked}>
      <div className="flex-1 min-h-0 glass-panel rounded-2xl overflow-hidden flex flex-col text-white">
        {/* Bandeau Scoreboard 5v5 haut contraste (fidèle à O101 Ladder Race) */}
        <div className="shrink-0 shadow-sm">
          <div className="flex items-center justify-between px-2.5 py-1 bg-slate-100 text-slate-950 border-b border-slate-300">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  myWinning ? 'bg-emerald-600' : 'bg-orange-500'
                }`}
              />
              <span className="text-[13px] font-extrabold tracking-tight truncate">
                {myHeader}
              </span>
              {settings.scoringMode === 'optimistic' && (
                <span className="px-1 py-0 text-[9px] font-bold rounded bg-slate-900 text-amber-300 shrink-0">
                  OPT
                </span>
              )}
            </div>
            <span className="text-[15px] font-black tabular-nums leading-none">
              {matchData ? matchData.myTotalScore : 0}
            </span>
          </div>

          <div className="flex items-center justify-between px-2.5 py-1 bg-slate-100 text-slate-950">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  !myWinning ? 'bg-emerald-600' : 'bg-slate-400'
                }`}
              />
              <span className="text-[13px] font-extrabold tracking-tight truncate">
                {oppHeader}
              </span>
            </div>
            <span className="text-[15px] font-black tabular-nums leading-none">
              {matchData ? matchData.oppTotalScore : 0}
            </span>
          </div>
        </div>

        {/* Corps : groupes tactiques et coureurs */}
        {!matchData ? (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-300 px-3 text-center">
            {connected
              ? 'En attente des données de course…'
              : 'Connexion à ws://localhost:8080…'}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto">
            {matchData.groups.map((group, groupIdx) => (
              <div key={group.id} className="mb-1 last:mb-0">
                {/* En-tête gris clair de groupe (Leading group / Chasing group / Rider) */}
                <div className="flex items-center justify-between px-2 py-0.5 bg-slate-300/95 text-slate-950 text-[11px] font-extrabold tracking-tight tabular-nums">
                  <span className="truncate">{group.title}</span>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {groupIdx > 0 && (
                      <span className="font-extrabold">
                        {formatGroupGap(group.gapFromLeadSec)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-0.5 font-bold text-slate-800">
                      <span>{group.avgSpeedKmh}</span>
                      <Gauge className="w-3 h-3 text-slate-700" />
                    </span>
                  </div>
                </div>

                {/* Lignes des coureurs du groupe */}
                <div className="divide-y divide-white/5">
                  {group.riders.map((rider) => {
                    const isMyTeam = rider.side === 'my';
                    const wkgColor = getO101WkgColor(rider.wkg);

                    return (
                      <div
                        key={rider.id}
                        className={`px-2 py-1 flex items-center justify-between gap-2 tabular-nums transition-colors ${
                          rider.isSelf
                            ? 'bg-blue-600/80'
                            : 'bg-slate-900/70 hover:bg-slate-800/75'
                        }`}
                      >
                        {/* Gauche : SpeedDelta + Points Ladder + Nom */}
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <SpeedDeltaIndicator level={group.speedDeltaLevel} />
                          <span
                            className={`w-4 text-right text-[11px] font-bold shrink-0 ${
                              rider.isSelf ? 'text-blue-100' : 'text-slate-400'
                            }`}
                          >
                            {rider.points}
                          </span>
                          <span className="text-xs font-bold text-white truncate">
                            {rider.name}
                          </span>
                        </div>

                        {/* Droite : Badge d'équipe (cliquable en mode déverrouillé) + W / FC / Wkg */}
                        <div className="flex flex-col items-end shrink-0 leading-none gap-0.5">
                          <button
                            type="button"
                            disabled={locked || rider.isSelf}
                            onClick={() => handleToggleRiderTeam(rider)}
                            title={
                              !locked && !rider.isSelf
                                ? 'Cliquer pour basculer ce coureur entre Mon équipe et Adversaire'
                                : undefined
                            }
                            className={`widget-no-drag px-1.5 py-0.5 rounded text-[9px] font-extrabold tracking-wide uppercase transition-transform ${
                              isMyTeam
                                ? 'bg-orange-500 text-white'
                                : 'bg-emerald-700 text-emerald-50'
                            } ${
                              !locked && !rider.isSelf
                                ? 'cursor-pointer hover:scale-105'
                                : 'cursor-default'
                            }`}
                          >
                            {rider.badgeText}
                          </button>

                          <div className="flex items-center gap-1.5 text-[11px]">
                            <span className="text-slate-300 font-medium">
                              {rider.power}
                              <span className="text-[9px] text-slate-400 ml-0.5">w</span>
                            </span>

                            {rider.heartRate > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-slate-300">
                                <span>{rider.heartRate}</span>
                                <Heart className="w-2.5 h-2.5 text-rose-400 fill-rose-400" />
                              </span>
                            )}

                            <span
                              className={`inline-flex items-center gap-0.5 font-extrabold text-xs ${wkgColor}`}
                            >
                              <span>{rider.wkg.toFixed(1)}</span>
                              <Zap className="w-2.5 h-2.5 fill-current" />
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </WidgetFrame>
  );
};
