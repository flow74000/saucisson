import React, { useEffect, useRef } from 'react';
import type { PowerGraphWindowMinutes, PowerZone } from '../../../shared/types';
import { useOverlayControl } from '../../hooks/useOverlayControl';
import { useTelemetry } from '../../hooks/useTelemetry';
import { WidgetFrame } from '../WidgetFrame';

const MAX_BUFFER_SECONDS = 15 * 60; // 900s (15 min max en mémoire à 1 Hz)
const TARGET_FRAME_INTERVAL_MS = 33; // ~30 FPS fluides pour le défilement continu

const ZONE_RGB: Record<PowerZone, readonly [number, number, number]> = {
  Z1: [148, 163, 184], // #94A3B8
  Z2: [56, 189, 248],  // #38BDF8
  Z3: [52, 211, 153],  // #34D399
  Z4: [251, 191, 36],  // #FBBF24
  Z5: [251, 146, 60],  // #FB923C
  Z6: [244, 63, 94],   // #F43F5E
};

interface BufferSample {
  sec: number;
  t: number;
  power: number;
  hr: number;
  zone: PowerZone;
  powerSum: number;
  count: number;
}

interface LiveTipState {
  t: number;
  power: number;
  hr: number;
  zone: PowerZone;
  ftp: number;
}

interface ScreenPoint {
  x: number;
  y: number;
  zone: PowerZone;
  hr: number;
}

function computeZoneFromPower(power: number, ftp: number): PowerZone {
  const ratio = power / Math.max(1, ftp);
  if (ratio < 0.55) return 'Z1';
  if (ratio < 0.75) return 'Z2';
  if (ratio < 0.9) return 'Z3';
  if (ratio < 1.05) return 'Z4';
  if (ratio < 1.2) return 'Z5';
  return 'Z6';
}

function zoneRgba(zone: PowerZone, alpha: number): string {
  const [r, g, b] = ZONE_RGB[zone];
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function traceSmoothCurve(
  ctx: CanvasRenderingContext2D,
  points: ReadonlyArray<{ x: number; y: number }>
): void {
  if (points.length === 0) return;
  ctx.moveTo(points[0].x, points[0].y);
  if (points.length === 1) return;

  for (let i = 0; i < points.length - 1; i++) {
    const curr = points[i];
    const next = points[i + 1];
    const midX = (curr.x + next.x) * 0.5;
    const midY = (curr.y + next.y) * 0.5;
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
  }

  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
}

export const PowerGraphWidget: React.FC = () => {
  const { telemetry } = useTelemetry();
  const { state } = useOverlayControl();

  const locked = state?.locked ?? false;
  const widgetOptions = state?.widgets?.['power-graph']?.options;
  const windowMinutes: PowerGraphWindowMinutes = state?.powerGraph?.windowMinutes ?? 10;
  const showHeartRate: boolean =
    typeof widgetOptions?.showHeartRate === 'boolean'
      ? widgetOptions.showHeartRate
      : (state?.powerGraph?.showHeartRate ?? true);
  const showFtpLine: boolean = widgetOptions?.showFtpLine !== false;

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ftpLabelRef = useRef<HTMLSpanElement | null>(null);

  const bufferRef = useRef<BufferSample[]>([]);
  const liveTipRef = useRef<LiveTipState | null>(null);
  const lastElapsedSecRef = useRef<number>(0);
  const clockOffsetMsRef = useRef<number | null>(null);

  const settingsRef = useRef<{
    windowMinutes: PowerGraphWindowMinutes;
    showHeartRate: boolean;
    showFtpLine: boolean;
  }>({
    windowMinutes,
    showHeartRate,
    showFtpLine,
  });

  const cssSizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 0,
    height: 0,
    dpr: 1,
  });

  const animatedScaleRef = useRef<{
    maxPower: number | null;
    minHr: number | null;
    maxHr: number | null;
  }>({
    maxPower: null,
    minHr: null,
    maxHr: null,
  });

  settingsRef.current = { windowMinutes, showHeartRate, showFtpLine };

  // Alimentation du buffer local 1 Hz (jusqu'à 15 minutes = 900s) depuis useTelemetry()
  useEffect(() => {
    if (!telemetry) return;

    const nowPerf = performance.now();
    const incomingOffset = telemetry.timestamp - nowPerf;
    if (
      clockOffsetMsRef.current === null ||
      Math.abs(incomingOffset - clockOffsetMsRef.current) > 2500
    ) {
      clockOffsetMsRef.current = incomingOffset;
    } else {
      clockOffsetMsRef.current =
        clockOffsetMsRef.current * 0.85 + incomingOffset * 0.15;
    }

    // Détection d'une réinitialisation de session
    const elapsed = telemetry.sessionStats?.elapsedSec ?? 0;
    if (elapsed < lastElapsedSecRef.current - 2) {
      bufferRef.current = [];
      animatedScaleRef.current = { maxPower: null, minHr: null, maxHr: null };
    }
    lastElapsedSecRef.current = elapsed;

    const ftp = Math.max(80, telemetry.ftp || 280);
    const buf = bufferRef.current;

    // Pré-remplissage initial à partir des 60s d'historique si le widget vient d'être ouvert
    if (buf.length === 0 && telemetry.powerHistory.length > 0) {
      const sortedHistory = [...telemetry.powerHistory].sort((a, b) => a.t - b.t);
      for (const pt of sortedHistory) {
        const sec = Math.floor(pt.t / 1000);
        const p = Math.max(0, Math.round(pt.power));
        const h = Math.max(0, Math.round(pt.hr));
        const z = pt.zone || computeZoneFromPower(p, ftp);
        const prev = buf[buf.length - 1];
        if (prev && prev.sec === sec) {
          prev.powerSum += p;
          prev.count += 1;
          prev.power = Math.round(prev.powerSum / prev.count);
          prev.hr = h;
          prev.zone = computeZoneFromPower(prev.power, ftp);
          prev.t = pt.t;
        } else if (!prev || sec > prev.sec) {
          buf.push({
            sec,
            t: sec * 1000,
            power: p,
            hr: h,
            zone: z,
            powerSum: p,
            count: 1,
          });
        }
      }
    }

    const currentSec = Math.floor(telemetry.timestamp / 1000);
    const samplePower = Math.max(
      0,
      Math.round(
        telemetry.powerSmoothing === '3s' ? telemetry.power3s : telemetry.power
      )
    );
    const sampleHr = Math.max(0, Math.round(telemetry.heartRate));
    const sampleZone = computeZoneFromPower(samplePower, ftp);

    const last = buf[buf.length - 1];
    if (last && last.sec === currentSec) {
      last.powerSum += samplePower;
      last.count += 1;
      last.power = Math.round(last.powerSum / last.count);
      last.hr = sampleHr;
      last.zone = computeZoneFromPower(last.power, ftp);
    } else if (!last || currentSec > last.sec) {
      // Comble proprement les micro-trous (1..4s) pour maintenir un pas régulier à 1 Hz
      if (last && currentSec - last.sec > 1 && currentSec - last.sec <= 4) {
        const gapCount = currentSec - last.sec;
        for (let step = 1; step < gapCount; step++) {
          const interpSec = last.sec + step;
          const ratio = step / gapCount;
          const interpPower = Math.round(
            last.power + (samplePower - last.power) * ratio
          );
          const interpHr =
            last.hr > 0 && sampleHr > 0
              ? Math.round(last.hr + (sampleHr - last.hr) * ratio)
              : sampleHr || last.hr;
          buf.push({
            sec: interpSec,
            t: interpSec * 1000,
            power: interpPower,
            hr: interpHr,
            zone: computeZoneFromPower(interpPower, ftp),
            powerSum: interpPower,
            count: 1,
          });
        }
      }

      buf.push({
        sec: currentSec,
        t: currentSec * 1000,
        power: samplePower,
        hr: sampleHr,
        zone: sampleZone,
        powerSum: samplePower,
        count: 1,
      });
    }

    const minAllowedSec = currentSec - MAX_BUFFER_SECONDS - 5;
    while (buf.length > 0 && buf[0].sec < minAllowedSec) {
      buf.shift();
    }

    liveTipRef.current = {
      t: telemetry.timestamp,
      power: samplePower,
      hr: sampleHr,
      zone: sampleZone,
      ftp,
    };
  }, [telemetry]);

  // Gestion HiDPI Canvas + ResizeObserver + boucle de rendu fluide droite -> gauche
  useEffect(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const syncCanvasResolution = (): void => {
      const rect = wrapper.getBoundingClientRect();
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const cssWidth = Math.max(1, Math.floor(rect.width));
      const cssHeight = Math.max(1, Math.floor(rect.height));

      const targetPixelW = Math.round(cssWidth * dpr);
      const targetPixelH = Math.round(cssHeight * dpr);

      if (canvas.width !== targetPixelW || canvas.height !== targetPixelH) {
        canvas.width = targetPixelW;
        canvas.height = targetPixelH;
      }

      cssSizeRef.current = { width: cssWidth, height: cssHeight, dpr };
    };

    syncCanvasResolution();

    const resizeObserver = new ResizeObserver(() => {
      syncCanvasResolution();
    });
    resizeObserver.observe(wrapper);

    let rafId = 0;
    let lastDrawPerf = 0;

    const renderFrame = (perfNow: number): void => {
      rafId = window.requestAnimationFrame(renderFrame);

      if (perfNow - lastDrawPerf < TARGET_FRAME_INTERVAL_MS) {
        return;
      }
      lastDrawPerf = perfNow;

      const dprCheck = Math.max(1, window.devicePixelRatio || 1);
      if (dprCheck !== cssSizeRef.current.dpr) {
        syncCanvasResolution();
      }

      const { width: W, height: H, dpr } = cssSizeRef.current;
      if (W <= 2 || H <= 2) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const tip = liveTipRef.current;
      const ftp = tip?.ftp ?? 280;
      const {
        windowMinutes: winMin,
        showHeartRate: drawHr,
        showFtpLine: drawFtpLine,
      } = settingsRef.current;
      const windowMs = winMin * 60 * 1000;

      const topPad = 6;
      const bottomPad = 1;
      const bottomY = H - bottomPad;
      const plotH = Math.max(16, bottomY - topPad);

      const buf = bufferRef.current;
      const nowMs =
        clockOffsetMsRef.current !== null
          ? perfNow + clockOffsetMsRef.current
          : Date.now();
      const startMs = nowMs - windowMs;

      // Sélectionne les échantillons dans la fenêtre glissante (+1 point juste avant le bord gauche pour continuité)
      let firstIdx = 0;
      while (firstIdx < buf.length && buf[firstIdx].t < startMs) {
        firstIdx += 1;
      }
      const sliceStart = Math.max(0, firstIdx - 1);
      const visibleSamples = buf.slice(sliceStart);

      // Calcul des bornes dynamiques (Auto-scale Puissance & FC)
      let maxPowerInWindow = 0;
      let minHrInWindow = Number.POSITIVE_INFINITY;
      let maxHrInWindow = 0;
      let validHrCount = 0;

      for (const s of visibleSamples) {
        if (s.power > maxPowerInWindow) {
          maxPowerInWindow = s.power;
        }
        if (s.hr > 0) {
          validHrCount += 1;
          if (s.hr < minHrInWindow) minHrInWindow = s.hr;
          if (s.hr > maxHrInWindow) maxHrInWindow = s.hr;
        }
      }
      if (tip) {
        if (tip.power > maxPowerInWindow) maxPowerInWindow = tip.power;
        if (tip.hr > 0) {
          validHrCount += 1;
          if (tip.hr < minHrInWindow) minHrInWindow = tip.hr;
          if (tip.hr > maxHrInWindow) maxHrInWindow = tip.hr;
        }
      }

      const targetMaxPower = Math.max(ftp * 1.5, maxPowerInWindow * 1.1, 150);
      const targetMinHr =
        validHrCount > 0 ? Math.min(100, minHrInWindow - 10) : 90;
      const targetMaxHr =
        validHrCount > 0 ? Math.max(190, maxHrInWindow + 5) : 195;

      const scales = animatedScaleRef.current;
      scales.maxPower =
        scales.maxPower === null
          ? targetMaxPower
          : scales.maxPower + (targetMaxPower - scales.maxPower) * 0.18;
      scales.minHr =
        scales.minHr === null
          ? targetMinHr
          : scales.minHr + (targetMinHr - scales.minHr) * 0.18;
      scales.maxHr =
        scales.maxHr === null
          ? targetMaxHr
          : scales.maxHr + (targetMaxHr - scales.maxHr) * 0.18;

      const maxPowerY = scales.maxPower;
      const minHrY = scales.minHr;
      const maxHrY = Math.max(minHrY + 20, scales.maxHr);

      const powerToY = (p: number): number =>
        bottomY - Math.min(1, Math.max(0, p / maxPowerY)) * plotH;

      const hrToY = (hrVal: number): number =>
        bottomY -
        2 -
        Math.min(1, Math.max(0, (hrVal - minHrY) / (maxHrY - minHrY))) *
          Math.max(10, plotH - 6);

      // Positionne la ligne FTP en pointillés et le micro-label FTP à gauche
      const ftpY = powerToY(ftp);
      const crispFtpY = Math.round(ftpY) + 0.5;

      if (ftpLabelRef.current) {
        const clampedTop = Math.min(H - 13, Math.max(2, ftpY - 6));
        ftpLabelRef.current.style.top = `${clampedTop.toFixed(1)}px`;
      }

      // Projection écran (droite = temps présent, gauche = passé)
      const screenPts: ScreenPoint[] = [];
      for (const s of visibleSamples) {
        const x = W - ((nowMs - s.t) / windowMs) * W;
        screenPts.push({
          x,
          y: powerToY(s.power),
          zone: s.zone,
          hr: s.hr,
        });
      }

      if (tip) {
        const lastPt = screenPts[screenPts.length - 1];
        if (!lastPt || W - lastPt.x > 0.35) {
          screenPts.push({
            x: W,
            y: powerToY(tip.power),
            zone: tip.zone,
            hr: tip.hr,
          });
        } else {
          lastPt.x = W;
          lastPt.y = powerToY(tip.power);
          lastPt.zone = tip.zone;
          lastPt.hr = tip.hr;
        }
      }

      // 1. Aire de puissance par segments de zone FTP (dégradé vertical 70% -> 10%) + ligne supérieure blanche 1.5px
      if (screenPts.length >= 2) {
        ctx.save();
        ctx.beginPath();
        traceSmoothCurve(ctx, screenPts);
        ctx.lineTo(screenPts[screenPts.length - 1].x, bottomY);
        ctx.lineTo(screenPts[0].x, bottomY);
        ctx.closePath();
        ctx.clip();

        let runStart = 0;
        while (runStart < screenPts.length) {
          const runZone = screenPts[runStart].zone;
          let runEnd = runStart;
          let peakY = screenPts[runStart].y;

          while (
            runEnd + 1 < screenPts.length &&
            screenPts[runEnd + 1].zone === runZone
          ) {
            runEnd += 1;
            if (screenPts[runEnd].y < peakY) {
              peakY = screenPts[runEnd].y;
            }
          }

          const leftX =
            runStart === 0
              ? Math.min(0, screenPts[0].x)
              : (screenPts[runStart - 1].x + screenPts[runStart].x) * 0.5;
          const rightX =
            runEnd === screenPts.length - 1
              ? W
              : (screenPts[runEnd].x + screenPts[runEnd + 1].x) * 0.5;

          const gradTopY = Math.min(bottomY - 6, peakY);
          const grad = ctx.createLinearGradient(0, gradTopY, 0, bottomY);
          grad.addColorStop(0, zoneRgba(runZone, 0.7));
          grad.addColorStop(1, zoneRgba(runZone, 0.1));

          ctx.fillStyle = grad;
          ctx.fillRect(
            leftX - 0.35,
            0,
            Math.max(0.8, rightX - leftX + 0.7),
            H
          );

          runStart = runEnd + 1;
        }

        ctx.restore();

        // Ligne supérieure blanche fine (1.5px, rgba(255,255,255,0.85))
        ctx.save();
        ctx.beginPath();
        traceSmoothCurve(ctx, screenPts);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      }

      // 2. Ligne FTP horizontale en pointillés ultra-discrète
      if (drawFtpLine) {
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.lineWidth = 1;
        ctx.moveTo(28, crispFtpY);
        ctx.lineTo(W, crispFtpY);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Courbe FC lissée (#F43F5E, 2px + ombre portée rgba(0,0,0,0.6))
      if (drawHr && screenPts.length >= 2) {
        const hrSegments: Array<Array<{ x: number; y: number }>> = [];
        let currentSegment: Array<{ x: number; rawHr: number }> = [];

        const flushSegment = (): void => {
          if (currentSegment.length >= 2) {
            const smoothed = currentSegment.map((pt, idx, arr) => {
              const prevHr = arr[Math.max(0, idx - 1)].rawHr;
              const nextHr = arr[Math.min(arr.length - 1, idx + 1)].rawHr;
              const avgHr = prevHr * 0.25 + pt.rawHr * 0.5 + nextHr * 0.25;
              return { x: pt.x, y: hrToY(avgHr) };
            });
            hrSegments.push(smoothed);
          }
          currentSegment = [];
        };

        for (const pt of screenPts) {
          if (pt.hr > 0) {
            currentSegment.push({ x: pt.x, rawHr: pt.hr });
          } else {
            flushSegment();
          }
        }
        flushSegment();

        if (hrSegments.length > 0) {
          ctx.save();
          ctx.strokeStyle = '#F43F5E';
          ctx.lineWidth = 2;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 1;

          for (const seg of hrSegments) {
            ctx.beginPath();
            traceSmoothCurve(ctx, seg);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
    };
  }, []);

  return (
    <WidgetFrame title="Graphique Puissance & FC" locked={locked}>
      <div
        ref={wrapperRef}
        style={{ backgroundColor: 'rgba(9, 9, 11, 0.52)' }}
        className="relative w-full h-full glass-panel rounded-2xl overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          className="block w-full h-full pointer-events-none"
        />

        {/* Micro-label FTP discret aligné dynamiquement sur la ligne FTP */}
        {showFtpLine && (
          <span
            ref={ftpLabelRef}
            style={{ top: '50%' }}
            className="pointer-events-none select-none absolute left-2 text-[10px] leading-none font-telemetry font-semibold tracking-wider text-zinc-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
          >
            FTP
          </span>
        )}
      </div>
    </WidgetFrame>
  );
};
