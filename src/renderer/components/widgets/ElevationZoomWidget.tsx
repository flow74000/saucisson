import React, { useRef } from 'react';
import {
  altitudeAt,
  getGradeColor,
  gradeAt,
  type ElevationProfile,
} from '../../../shared/elevationProfile';
import { useCanvasRenderLoop } from '../../hooks/useCanvasRenderLoop';
import {
  advanceElevationTrack,
  useElevationTrack,
} from '../../hooks/useElevationTrack';
import { useOverlayControl } from '../../hooks/useOverlayControl';
import { useTelemetry } from '../../hooks/useTelemetry';
import { WidgetFrame } from '../WidgetFrame';

const MIN_VERTICAL_SPAN_M = 30;
const PAST_ALPHA_FACTOR = 0.5;

function hexToRgba(hex: string, alpha: number): string {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`;
}

function getGradeTextClass(grade: number): string {
  if (grade >= 11) return 'text-rose-400';
  if (grade >= 8) return 'text-orange-400';
  if (grade >= 5) return 'text-amber-400';
  if (grade >= 2) return 'text-sky-400';
  return 'text-white';
}

function formatTick(meters: number): string {
  return meters % 1000 === 0 ? `+${meters / 1000}km` : meters > 1000 ? `+${(meters / 1000).toFixed(1)}km` : `+${meters}m`;
}

interface CrestSample {
  d: number;
  x: number;
  y: number;
  color: string;
  past: boolean;
}

/**
 * Zoom sur la portion de route immédiate (−200 m / +1.5 km par défaut), colorée par tranche de pente.
 */
export const ElevationZoomWidget: React.FC = () => {
  const { telemetry } = useTelemetry();
  const { state } = useOverlayControl();
  const locked = state?.locked ?? false;
  const behindM = Math.max(0, state?.elevation?.behindMeters ?? 200);
  const aheadM = state?.elevation?.aheadMeters ?? 1500;

  const trackRef = useElevationTrack(telemetry);
  const gainLabelRef = useRef<HTMLSpanElement | null>(null);
  const lastLabelUpdateRef = useRef<number>(0);
  const windowRef = useRef<{ behindM: number; aheadM: number }>({ behindM, aheadM });
  windowRef.current = { behindM, aheadM };

  // Échelle verticale lissée (évite les sauts lorsque la fenêtre glisse)
  const scaleRef = useRef<{ low: number; span: number; init: boolean }>({
    low: 0,
    span: MIN_VERTICAL_SPAN_M,
    init: false,
  });

  const { canvasRef, containerRef } = useCanvasRenderLoop((ctx, W, H, now, dt) => {
    const track = trackRef.current;
    const profile: ElevationProfile | null = track.profile;
    const playerD = advanceElevationTrack(track, now, dt);

    if (!profile || playerD === null) {
      ctx.save();
      ctx.font = '600 11px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(161, 161, 170, 0.75)';
      ctx.fillText('PROFIL INDISPONIBLE', W / 2, H / 2);
      ctx.restore();
      if (gainLabelRef.current) gainLabelRef.current.textContent = '';
      return;
    }

    const { behindM: behind, aheadM: ahead } = windowRef.current;
    const range = behind + ahead;

    const padTop = 24;
    const padBottom = 14;
    const padX = 8;
    const plotW = W - padX * 2;
    const plotH = H - padTop - padBottom;
    if (plotW <= 10 || plotH <= 6) return;

    const startD = playerD - behind;
    const toX = (d: number): number => padX + ((d - startD) / range) * plotW;
    const inProfile = (d: number): boolean => profile.looped || (d >= 0 && d <= profile.lengthM);

    // 1. Échantillons ancrés sur une grille absolue (pas de scintillement pendant le défilement)
    const stepAbs = Math.max(4, range / Math.max(60, plotW / 2));
    const firstK = Math.floor(startD / stepAbs);
    const lastK = Math.ceil((startD + range) / stepAbs);
    const raw: Array<{ d: number; alt: number }> = [];
    for (let k = firstK; k <= lastK; k++) {
      const d = Math.min(startD + range, Math.max(startD, k * stepAbs));
      if (!inProfile(d)) continue;
      raw.push({ d, alt: altitudeAt(profile, d) });
    }
    if (raw.length < 2) return;

    // 2. Échelle verticale lissée
    let minA = Number.POSITIVE_INFINITY;
    let maxA = Number.NEGATIVE_INFINITY;
    for (const s of raw) {
      if (s.alt < minA) minA = s.alt;
      if (s.alt > maxA) maxA = s.alt;
    }
    const targetSpan = Math.max(MIN_VERTICAL_SPAN_M, (maxA - minA) * 1.15);
    const targetLow = (maxA + minA) / 2 - targetSpan / 2;
    const scale = scaleRef.current;
    if (!scale.init) {
      scale.low = targetLow;
      scale.span = targetSpan;
      scale.init = true;
    } else {
      const a = 1 - Math.exp(-dt * 3);
      scale.low += (targetLow - scale.low) * a;
      scale.span += (targetSpan - scale.span) * a;
    }
    const toY = (alt: number): number => padTop + plotH - ((alt - scale.low) / scale.span) * plotH;
    const baseY = padTop + plotH;

    const samples: CrestSample[] = raw.map((s) => ({
      d: s.d,
      x: toX(s.d),
      y: toY(s.alt),
      color: getGradeColor(gradeAt(profile, s.d + stepAbs / 2, Math.max(10, stepAbs))),
      past: s.d < playerD,
    }));

    // 3. Remplissage par tranches de pente (dégradé vertical 65 % → 10 %)
    let runStart = 0;
    for (let i = 1; i <= samples.length; i++) {
      const prev = samples[i - 1];
      const curr = samples[i];
      const boundary =
        i === samples.length || curr.color !== prev.color || curr.past !== prev.past;
      if (!boundary) continue;

      const endIdx = Math.min(samples.length - 1, i);
      const runColor = samples[runStart].color;
      const alphaFactor = samples[runStart].past ? PAST_ALPHA_FACTOR : 1;

      ctx.beginPath();
      ctx.moveTo(samples[runStart].x, baseY);
      for (let j = runStart; j <= endIdx; j++) ctx.lineTo(samples[j].x, samples[j].y);
      ctx.lineTo(samples[endIdx].x, baseY);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, padTop, 0, baseY);
      grad.addColorStop(0, hexToRgba(runColor, 0.65 * alphaFactor));
      grad.addColorStop(1, hexToRgba(runColor, 0.1 * alphaFactor));
      ctx.fillStyle = grad;
      ctx.fill();

      runStart = i;
    }

    // 4. Ligne de crête blanche fine (1.5px)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(samples[0].x, samples[0].y);
    for (let i = 1; i < samples.length; i++) ctx.lineTo(samples[i].x, samples[i].y);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // 5. Micro-repères de distance devant le joueur
    ctx.save();
    ctx.font = '500 10px "Barlow Condensed", sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#A1A1AA';
    ctx.strokeStyle = 'rgba(161, 161, 170, 0.45)';
    ctx.lineWidth = 1;
    for (let m = 500; m <= ahead; m += 500) {
      const tx = toX(playerD + m);
      if (tx > W - 12) continue;
      ctx.beginPath();
      ctx.moveTo(tx, baseY);
      ctx.lineTo(tx, baseY + 3);
      ctx.stroke();
      ctx.fillText(formatTick(m), tx, H - 0.5);
    }
    ctx.restore();

    // 6. Coureurs proches posés sur la crête
    for (const r of track.riders) {
      if (r.offsetM < -behind || r.offsetM > ahead) continue;
      const rd = playerD + r.offsetM;
      if (!inProfile(rd)) continue;
      const rx = toX(rd);
      const ry = toY(altitudeAt(profile, rd));
      let fill = 'rgba(255, 255, 255, 0.85)';
      if (r.wkg >= 6) fill = '#F43F5E';
      else if (r.wkg > 4.5) fill = '#FBBF24';
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 3;
      ctx.beginPath();
      ctx.arc(rx, ry, 2.25, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();
    }

    // 7. Position du joueur : ligne verticale fine + point lumineux
    const px = toX(playerD);
    const py = toY(altitudeAt(profile, playerD));
    const playerColor = getGradeColor(track.grade);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(px, padTop - 6);
    ctx.lineTo(px, baseY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const halo = ctx.createRadialGradient(px, py, 1, px, py, 11);
    halo.addColorStop(0, hexToRgba(playerColor, 0.7));
    halo.addColorStop(1, hexToRgba(playerColor, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(px, py, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = playerColor;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(px, py, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(9, 9, 11, 0.85)';
    ctx.stroke();
    ctx.restore();

    // 8. Dénivelé positif restant dans la fenêtre avant (mise à jour 2 Hz, sans re-render React)
    if (gainLabelRef.current && now - lastLabelUpdateRef.current > 500) {
      lastLabelUpdateRef.current = now;
      let gain = 0;
      let prevAlt = altitudeAt(profile, playerD);
      for (let m = 10; m <= ahead; m += 10) {
        const d = playerD + m;
        if (!inProfile(d)) break;
        const a = altitudeAt(profile, d);
        if (a > prevAlt) gain += a - prevAlt;
        prevAlt = a;
      }
      gainLabelRef.current.textContent = `▲ ${Math.round(gain)} m`;
    }
  });

  const grade = telemetry?.grade ?? 0;

  return (
    <WidgetFrame title="Profil de la zone" locked={locked}>
      <div className="relative w-full h-full glass-panel rounded-2xl border border-white/10 overflow-hidden">
        <div ref={containerRef} className="absolute inset-0 pointer-events-none">
          <canvas ref={canvasRef} className="block w-full h-full" />
        </div>

        {/* Pente instantanée (coin haut gauche) */}
        <div className="pointer-events-none select-none absolute top-1.5 left-2.5 flex items-baseline gap-1.5">
          <span
            className={`font-telemetry text-xl font-bold tabular-nums leading-none transition-colors duration-300 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${getGradeTextClass(grade)}`}
          >
            {telemetry ? `${grade.toFixed(1)}%` : '--%'}
          </span>
        </div>

        {/* Dénivelé positif à venir (coin haut droit) */}
        <div className="pointer-events-none select-none absolute top-2 right-2.5 flex items-baseline gap-1">
          <span
            ref={gainLabelRef}
            className="font-telemetry text-[11px] font-semibold tabular-nums leading-none text-zinc-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
          />
          <span className="font-telemetry text-[10px] font-medium tabular-nums leading-none text-zinc-500">
            {formatTick(aheadM).replace('+', '/ ')}
          </span>
        </div>
      </div>
    </WidgetFrame>
  );
};
