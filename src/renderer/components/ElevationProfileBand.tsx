import React from 'react';
import { altitudeAt, type ElevationProfile } from '../../shared/elevationProfile';
import { useCanvasRenderLoop } from '../hooks/useCanvasRenderLoop';
import {
  advanceElevationTrack,
  type ElevationTrackState,
} from '../hooks/useElevationTrack';

export interface ElevationProfileBandProps {
  trackRef: React.MutableRefObject<ElevationTrackState>;
  /** true si la Mini-Map affiche son fond de carte (panneau verre) : ombres allégées */
  onGlass: boolean;
}

const MIN_VERTICAL_SPAN_M = 24;

function formatKm(meters: number): string {
  return meters >= 10_000 ? `${(meters / 1000).toFixed(0)} km` : `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Bande compacte du profil altimétrique global de la route en cours (bas de la Mini-Map).
 * Courbe blanche fine + dégradé gris-blanc très léger + marqueur lumineux du joueur.
 */
export const ElevationProfileBand: React.FC<ElevationProfileBandProps> = ({
  trackRef,
  onGlass,
}) => {
  const { canvasRef, containerRef } = useCanvasRenderLoop((ctx, W, H, now, dt) => {
    const track = trackRef.current;
    const profile: ElevationProfile | null = track.profile;
    if (!profile) return;

    const playerD = advanceElevationTrack(track, now, dt);

    const padTop = 5;
    const padBottom = 3;
    const padX = 2;
    const plotW = W - padX * 2;
    const plotH = H - padTop - padBottom;
    if (plotW <= 4 || plotH <= 4) return;

    const span = Math.max(MIN_VERTICAL_SPAN_M, profile.maxAlt - profile.minAlt);
    const midAlt = (profile.maxAlt + profile.minAlt) / 2;
    const altLow = midAlt - span / 2;

    const toX = (d: number): number => padX + (d / profile.lengthM) * plotW;
    const toY = (alt: number): number => padTop + plotH - ((alt - altLow) / span) * plotH;

    // Échantillonnage d'une colonne par pixel CSS
    const columns = Math.max(16, Math.round(plotW));
    const pts: Array<{ x: number; y: number }> = [];
    for (let c = 0; c <= columns; c++) {
      const d = (c / columns) * profile.lengthM;
      pts.push({ x: toX(d), y: toY(altitudeAt(profile, d)) });
    }

    const baseY = H - padBottom;

    // 1. Remplissage dégradé translucide très léger
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, baseY);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(pts[pts.length - 1].x, baseY);
    ctx.closePath();
    const fillGrad = ctx.createLinearGradient(0, padTop, 0, baseY);
    fillGrad.addColorStop(0, 'rgba(244, 244, 245, 0.24)');
    fillGrad.addColorStop(1, 'rgba(244, 244, 245, 0.02)');
    ctx.fillStyle = fillGrad;
    ctx.fill();
    ctx.restore();

    // 2. Portion déjà parcourue légèrement plus dense
    if (playerD !== null) {
      const px = toX(playerD);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, px, H);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, baseY);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.lineTo(pts[pts.length - 1].x, baseY);
      ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
      ctx.fill();
      ctx.restore();
    }

    // 3. Ligne de crête blanche fine
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = onGlass ? 1.5 : 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.lineWidth = 1.25;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // 4. Longueur totale en tout petit (coin bas droit)
    ctx.save();
    ctx.font = '600 9px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(161, 161, 170, 0.9)';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 2;
    ctx.fillText(formatKm(profile.lengthM), W - padX - 1, H - 1);
    ctx.restore();

    // 5. Marqueur du joueur : ligne verticale discrète + point lumineux
    if (playerD !== null) {
      const px = toX(playerD);
      const py = toY(altitudeAt(profile, playerD));

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(px, padTop - 2);
      ctx.lineTo(px, baseY);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.shadowColor = 'rgba(56, 189, 248, 0.95)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(9, 9, 11, 0.85)';
      ctx.stroke();
      ctx.restore();
    }
  });

  return (
    <div ref={containerRef} className="relative w-full h-full pointer-events-none">
      <canvas ref={canvasRef} className="absolute inset-0 block w-full h-full" />
    </div>
  );
};
