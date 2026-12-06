import React, { useEffect, useRef } from 'react';
import type {
  MiniMapOrientation,
  MiniMapZoom,
  PowerZone,
  TelemetrySource,
} from '../../../shared/types';
import { useOverlayControl } from '../../hooks/useOverlayControl';
import { useTelemetry } from '../../hooks/useTelemetry';
import { useElevationTrack } from '../../hooks/useElevationTrack';
import { ElevationProfileBand } from '../ElevationProfileBand';
import {
  getFallbackMockCompiledRoad,
  getOptionalWorldMapImage,
  getWorldCompiledRoads,
  getWorldMapImageRectMeters,
  getZoomRadiusMeters,
  getZwiftWorld,
  worldHeadingToMapHeading,
  worldMetersToMapXY,
  type CompiledMapRoad,
} from '../../utils/zwiftWorlds';
import { WidgetFrame } from '../WidgetFrame';

const MAX_TRAIL_POINTS = 2500;
const MIN_TRAIL_STEP_METERS = 3.5;

const ZONE_HALO_COLORS: Record<PowerZone, { hex: string; rgba: string }> = {
  Z1: { hex: '#94A3B8', rgba: 'rgba(148, 163, 184, 0.5)' },
  Z2: { hex: '#38BDF8', rgba: 'rgba(56, 189, 248, 0.6)' },
  Z3: { hex: '#34D399', rgba: 'rgba(52, 211, 153, 0.6)' },
  Z4: { hex: '#FBBF24', rgba: 'rgba(251, 191, 36, 0.7)' },
  Z5: { hex: '#FB923C', rgba: 'rgba(251, 146, 60, 0.75)' },
  Z6: { hex: '#F43F5E', rgba: 'rgba(244, 63, 94, 0.85)' },
};

interface InterpolatedRider {
  id: string;
  mx: number;
  my: number;
  targetMx: number;
  targetMy: number;
  wkg: number;
  lastSeenMs: number;
}

interface PlayerMapState {
  initialized: boolean;
  worldId: number;
  roadId: number;
  mx: number;
  my: number;
  targetMx: number;
  targetMy: number;
  mapHeading: number;
  targetMapHeading: number;
  powerZone: PowerZone;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * alpha;
}

function getGradeColorClass(grade: number): string {
  if (grade >= 10) return 'text-rose-400';
  if (grade >= 7) return 'text-orange-400';
  if (grade >= 4) return 'text-amber-400';
  return 'text-white';
}

function traceCompiledRoadOnScreen(
  ctx: CanvasRenderingContext2D,
  road: CompiledMapRoad,
  mapToScreen: (mx: number, my: number) => { sx: number; sy: number }
): void {
  const start = mapToScreen(road.startMx, road.startMy);
  ctx.moveTo(start.sx, start.sy);

  for (const seg of road.segments) {
    const end = mapToScreen(seg.endMx, seg.endMy);
    if (
      seg.cp1Mx !== undefined &&
      seg.cp1My !== undefined &&
      seg.cp2Mx !== undefined &&
      seg.cp2My !== undefined
    ) {
      const cp1 = mapToScreen(seg.cp1Mx, seg.cp1My);
      const cp2 = mapToScreen(seg.cp2Mx, seg.cp2My);
      ctx.bezierCurveTo(cp1.sx, cp1.sy, cp2.sx, cp2.sy, end.sx, end.sy);
    } else {
      ctx.lineTo(end.sx, end.sy);
    }
  }
}

export const MiniMapWidget: React.FC = () => {
  const { telemetry } = useTelemetry();
  const { state } = useOverlayControl();

  const locked = state?.locked ?? false;
  const widgetOptions = state?.widgets?.minimap?.options;
  const orientation: MiniMapOrientation = state?.minimap?.orientation ?? 'heading-up';
  const zoom: MiniMapZoom = state?.minimap?.zoom ?? 'medium';
  const showMapBackground: boolean =
    typeof widgetOptions?.showMapBackground === 'boolean'
      ? widgetOptions.showMapBackground
      : (state?.minimap?.showMapBackground ?? false);
  const showWorldName: boolean = widgetOptions?.showWorldName !== false;
  const showGrade: boolean = widgetOptions?.showGrade !== false;
  const showElevationProfile: boolean = state?.minimap?.showElevationProfile ?? true;
  const telemetrySource: TelemetrySource = state?.telemetrySource ?? 'mock';
  const elevationTrackRef = useElevationTrack(telemetry);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const playerRef = useRef<PlayerMapState>({
    initialized: false,
    worldId: 1,
    roadId: 0,
    mx: 0,
    my: 0,
    targetMx: 0,
    targetMy: 0,
    mapHeading: 0,
    targetMapHeading: 0,
    powerZone: 'Z1',
  });

  const ridersMapRef = useRef<Map<string, InterpolatedRider>>(new Map());
  const trailRef = useRef<Array<{ mx: number; my: number }>>([]);
  const lastElapsedSecRef = useRef<number>(0);

  const renderConfigRef = useRef<{
    orientation: MiniMapOrientation;
    zoom: MiniMapZoom;
    showMapBackground: boolean;
    telemetrySource: TelemetrySource;
  }>({
    orientation,
    zoom,
    showMapBackground,
    telemetrySource,
  });

  const cssSizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 0,
    height: 0,
    dpr: 1,
  });

  const animatedRadiusRef = useRef<number>(getZoomRadiusMeters(zoom));

  renderConfigRef.current = {
    orientation,
    zoom,
    showMapBackground,
    telemetrySource,
  };

  // Convertit et synchronise les positions joueur + coureurs dans le référentiel carte du monde actif
  useEffect(() => {
    if (!telemetry) return;

    const now = performance.now();
    const elapsed = telemetry.sessionStats?.elapsedSec ?? 0;
    const pState = playerRef.current;

    const worldId = telemetry.worldId || 1;
    const worldMeta = getZwiftWorld(worldId);
    const rotate = worldMeta.rotateRouteSelect;

    // Pré-déclenche le chargement des routes du monde courant dès réception de son worldId
    getWorldCompiledRoads(worldId);

    const { mx: nextMx, my: nextMy } = worldMetersToMapXY(telemetry.x, telemetry.y, rotate);
    const nextMapHeading = worldHeadingToMapHeading(telemetry.heading, rotate);

    const worldChanged = pState.initialized && pState.worldId !== worldId;
    const sessionReset = elapsed < lastElapsedSecRef.current - 2;
    lastElapsedSecRef.current = elapsed;

    const jumpDist = pState.initialized
      ? Math.hypot(nextMx - pState.targetMx, nextMy - pState.targetMy)
      : 0;
    const teleported = !pState.initialized || worldChanged || sessionReset || jumpDist > 250;

    if (teleported) {
      pState.initialized = true;
      pState.worldId = worldId;
      pState.roadId = telemetry.roadId ?? 0;
      pState.mx = nextMx;
      pState.my = nextMy;
      pState.targetMx = nextMx;
      pState.targetMy = nextMy;
      pState.mapHeading = nextMapHeading;
      pState.targetMapHeading = nextMapHeading;
      trailRef.current = [{ mx: nextMx, my: nextMy }];
      if (worldChanged || sessionReset) {
        ridersMapRef.current.clear();
      }
    } else {
      pState.worldId = worldId;
      pState.roadId = telemetry.roadId ?? pState.roadId;
      pState.targetMx = nextMx;
      pState.targetMy = nextMy;
      pState.targetMapHeading = nextMapHeading;

      const trail = trailRef.current;
      const lastPt = trail[trail.length - 1];
      if (
        !lastPt ||
        Math.hypot(nextMx - lastPt.mx, nextMy - lastPt.my) >= MIN_TRAIL_STEP_METERS
      ) {
        trail.push({ mx: nextMx, my: nextMy });
        if (trail.length > MAX_TRAIL_POINTS) {
          trail.shift();
        }
      }
    }

    pState.powerZone = telemetry.powerZone;

    const rMap = ridersMapRef.current;
    for (const nr of telemetry.nearbyRiders) {
      const { mx: rMx, my: rMy } = worldMetersToMapXY(nr.x, nr.y, rotate);
      const existing = rMap.get(nr.id);
      if (
        !existing ||
        Math.hypot(rMx - existing.targetMx, rMy - existing.targetMy) > 250
      ) {
        rMap.set(nr.id, {
          id: nr.id,
          mx: rMx,
          my: rMy,
          targetMx: rMx,
          targetMy: rMy,
          wkg: nr.wkg,
          lastSeenMs: now,
        });
      } else {
        existing.targetMx = rMx;
        existing.targetMy = rMy;
        existing.wkg = nr.wkg;
        existing.lastSeenMs = now;
      }
    }

    for (const [id, r] of rMap.entries()) {
      if (now - r.lastSeenMs > 3500) {
        rMap.delete(id);
      }
    }
  }, [telemetry]);

  // Boucle de rendu 60 FPS HiDPI Canvas avec lerp continu
  useEffect(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const syncCanvasSize = (): void => {
      const rect = wrapper.getBoundingClientRect();
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const cssW = Math.max(1, Math.floor(rect.width));
      const cssH = Math.max(1, Math.floor(rect.height));

      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      cssSizeRef.current = { width: cssW, height: cssH, dpr };
    };

    syncCanvasSize();

    const resizeObserver = new ResizeObserver(() => {
      syncCanvasSize();
    });
    resizeObserver.observe(wrapper);

    let rafId = 0;
    let prevFramePerf = performance.now();

    const renderFrame = (perfNow: number): void => {
      rafId = window.requestAnimationFrame(renderFrame);

      const dtSec = Math.min(0.1, Math.max(0.001, (perfNow - prevFramePerf) / 1000));
      prevFramePerf = perfNow;

      const dprCheck = Math.max(1, window.devicePixelRatio || 1);
      if (dprCheck !== cssSizeRef.current.dpr) {
        syncCanvasSize();
      }

      const { width: W, height: H, dpr } = cssSizeRef.current;
      if (W <= 4 || H <= 4) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const pState = playerRef.current;
      if (!pState.initialized) {
        return;
      }

      const posAlpha = 1 - Math.exp(-dtSec * 8.5);
      const headingAlpha = 1 - Math.exp(-dtSec * 7.0);
      const zoomAlpha = 1 - Math.exp(-dtSec * 9.0);

      pState.mx += (pState.targetMx - pState.mx) * posAlpha;
      pState.my += (pState.targetMy - pState.my) * posAlpha;
      pState.mapHeading = lerpAngle(
        pState.mapHeading,
        pState.targetMapHeading,
        headingAlpha
      );

      for (const rider of ridersMapRef.current.values()) {
        rider.mx += (rider.targetMx - rider.mx) * posAlpha;
        rider.my += (rider.targetMy - rider.my) * posAlpha;
      }

      const cfg = renderConfigRef.current;
      const targetRadiusM = getZoomRadiusMeters(cfg.zoom);
      animatedRadiusRef.current +=
        (targetRadiusM - animatedRadiusRef.current) * zoomAlpha;

      const viewRadiusM = Math.max(60, animatedRadiusRef.current);
      const cx = W * 0.5;
      const cy = H * 0.52;
      const radarHalfPx = Math.min(W, H) * 0.46;
      const pxPerMeter = radarHalfPx / viewRadiusM;

      // Cap en haut : fait pivoter l'espace carte autour du joueur pour placer mapHeading vers le haut (-pi/2)
      const mapRotation =
        cfg.orientation === 'heading-up' ? -Math.PI * 0.5 - pState.mapHeading : 0;
      const cosR = Math.cos(mapRotation);
      const sinR = Math.sin(mapRotation);

      const mapToScreen = (mx: number, my: number): { sx: number; sy: number } => {
        const dx = (mx - pState.mx) * pxPerMeter;
        const dy = (my - pState.my) * pxPerMeter;
        return {
          sx: cx + dx * cosR - dy * sinR,
          sy: cy + dx * sinR + dy * cosR,
        };
      };

      const worldMeta = getZwiftWorld(pState.worldId);

      // 1. Fond de carte image monochrome sombre (si activé et disponible)
      if (cfg.showMapBackground) {
        const mapImg = getOptionalWorldMapImage(pState.worldId);
        if (mapImg) {
          const imgRect = getWorldMapImageRectMeters(worldMeta);
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(mapRotation);
          ctx.scale(pxPerMeter, pxPerMeter);
          ctx.translate(-pState.mx, -pState.my);
          ctx.filter = 'grayscale(100%) brightness(0.45) contrast(1.15)';
          ctx.drawImage(
            mapImg,
            imgRect.left,
            imgRect.top,
            imgRect.width,
            imgRect.height
          );
          ctx.restore();
        }
      }

      // 2. Réseau routier vectoriel complet (devant ET derrière le joueur)
      const compiledRoads = getWorldCompiledRoads(pState.worldId);
      const cullRadiusM = viewRadiusM * 1.65;
      const cullMinMx = pState.mx - cullRadiusM;
      const cullMaxMx = pState.mx + cullRadiusM;
      const cullMinMy = pState.my - cullRadiusM;
      const cullMaxMy = pState.my + cullRadiusM;

      const roadsToRender: CompiledMapRoad[] = compiledRoads
        ? compiledRoads.filter(
            (r) =>
              r.maxMx >= cullMinMx &&
              r.minMx <= cullMaxMx &&
              r.maxMy >= cullMinMy &&
              r.minMy <= cullMaxMy
          )
        : cfg.telemetrySource === 'mock'
          ? [getFallbackMockCompiledRoad(worldMeta.rotateRouteSelect)]
          : [];

      if (roadsToRender.length > 0) {
        // 2a. Routes alentour : trait fin gris-blanc translucide (rgba(255, 255, 255, 0.25), 2px)
        ctx.save();
        ctx.beginPath();
        let hasSurrounding = false;
        for (const road of roadsToRender) {
          if (road.id === pState.roadId) continue;
          traceCompiledRoadOnScreen(ctx, road, mapToScreen);
          hasSurrounding = true;
        }
        if (hasSurrounding) {
          if (!cfg.showMapBackground) {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
            ctx.shadowBlur = 2.5;
          }
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
          ctx.lineWidth = 2;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        }
        ctx.restore();

        // 2b. Route actuelle (roadId) : trait net et lumineux (rgba(255, 255, 255, 0.75), 3.5px)
        const activeRoad = roadsToRender.find((r) => r.id === pState.roadId);
        if (activeRoad) {
          ctx.save();
          ctx.beginPath();
          traceCompiledRoadOnScreen(ctx, activeRoad, mapToScreen);
          ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
          ctx.shadowBlur = cfg.showMapBackground ? 2 : 4;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
          ctx.lineWidth = 3.5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2c. Léger accent subtil sur la trace déjà parcourue
      const trail = trailRef.current;
      if (trail.length >= 2) {
        ctx.save();
        ctx.beginPath();
        const firstT = mapToScreen(trail[0].mx, trail[0].my);
        ctx.moveTo(firstT.sx, firstT.sy);
        for (let i = 1; i < trail.length; i++) {
          const pt = mapToScreen(trail[i].mx, trail[i].my);
          ctx.lineTo(pt.sx, pt.sy);
        }
        const currScreen = mapToScreen(pState.mx, pState.my);
        ctx.lineTo(currScreen.sx, currScreen.sy);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
      }

      // 3. Coureurs proches (points de 3.5px, ambre/rose si effort intense wkg > 4.5)
      for (const rider of ridersMapRef.current.values()) {
        const { sx, sy } = mapToScreen(rider.mx, rider.my);
        if (sx < -12 || sx > W + 12 || sy < -12 || sy > H + 12) {
          continue;
        }

        let fillColor = 'rgba(255, 255, 255, 0.8)';
        let glowColor = 'rgba(0, 0, 0, 0.7)';

        if (rider.wkg >= 6.0) {
          fillColor = '#F43F5E';
          glowColor = 'rgba(244, 63, 94, 0.75)';
        } else if (rider.wkg > 4.5) {
          fillColor = '#FBBF24';
          glowColor = 'rgba(251, 191, 36, 0.65)';
        }

        ctx.save();
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = 5;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = fillColor;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(9, 9, 11, 0.85)';
        ctx.stroke();
        ctx.restore();
      }

      // 4. Joueur au centre : flèche directionnelle blanche + halo de zone FTP
      const zoneStyle = ZONE_HALO_COLORS[pState.powerZone];
      const arrowRotation =
        cfg.orientation === 'heading-up' ? 0 : pState.mapHeading + Math.PI * 0.5;

      ctx.save();
      ctx.translate(cx, cy);

      const haloGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, 15);
      haloGrad.addColorStop(0, zoneStyle.rgba);
      haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(arrowRotation);
      ctx.shadowColor = zoneStyle.hex;
      ctx.shadowBlur = 8;

      ctx.beginPath();
      ctx.moveTo(0, -7.5);
      ctx.lineTo(5.6, 5.8);
      ctx.lineTo(0, 3.0);
      ctx.lineTo(-5.6, 5.8);
      ctx.closePath();

      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(9, 9, 11, 0.8)';
      ctx.stroke();
      ctx.restore();
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
    };
  }, []);

  const worldName = getZwiftWorld(telemetry?.worldId ?? 1).name;
  const grade = telemetry?.grade ?? 0;
  const gradeColorClass = getGradeColorClass(grade);

  const containerClasses = showMapBackground
    ? 'relative w-full h-full flex flex-col glass-panel rounded-2xl overflow-hidden transition-all duration-300'
    : `relative w-full h-full flex flex-col ${
        locked ? 'bg-transparent' : 'bg-black/[0.01]'
      } border-0 backdrop-blur-none shadow-none rounded-2xl overflow-hidden transition-all duration-300`;

  const canvasMaskStyle: React.CSSProperties = showMapBackground
    ? {
        WebkitMaskImage:
          'radial-gradient(circle at center, black 64%, rgba(0, 0, 0, 0.85) 84%, transparent 100%)',
        maskImage:
          'radial-gradient(circle at center, black 64%, rgba(0, 0, 0, 0.85) 84%, transparent 100%)',
      }
    : {
        WebkitMaskImage:
          'radial-gradient(circle at center, black 58%, rgba(0, 0, 0, 0.72) 78%, transparent 98%)',
        maskImage:
          'radial-gradient(circle at center, black 58%, rgba(0, 0, 0, 0.72) 78%, transparent 98%)',
      };

  return (
    <WidgetFrame title="Mini-Map Radar" locked={locked}>
      <div className={containerClasses}>
        {/* Zone radar (flexible) */}
        <div className="relative flex-1 min-h-0">
        {/* Canvas radar HiDPI avec fondu radial périphérique */}
        <canvas
          ref={canvasRef}
          style={canvasMaskStyle}
          className="block w-full h-full pointer-events-none"
        />

        {/* Référence plein cadre pour ResizeObserver */}
        <div ref={wrapperRef} className="pointer-events-none absolute inset-0" />

        {/* Haut gauche : Nom du monde lisible directement sur le jeu 3D */}
        {showWorldName && (
          <div className="pointer-events-none select-none absolute top-2.5 left-3 flex items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.15em] text-zinc-300 font-semibold leading-none drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
              {worldName}
            </span>
          </div>
        )}

        {/* Haut droite : Pente en temps réel en Barlow Condensed */}
        {showGrade && (
          <div className="pointer-events-none select-none absolute top-2 right-3">
            <span
              className={`font-telemetry text-xl font-bold tabular-nums leading-none transition-colors duration-300 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${gradeColorClass}`}
            >
              {telemetry ? `${grade.toFixed(1)}%` : '--%'}
            </span>
          </div>
        )}
        </div>

        {/* Bande de profil altimétrique du parcours (flottante si le fond de carte est désactivé) */}
        {showElevationProfile && (
          <div
            className={`relative shrink-0 h-[22%] min-h-[30px] max-h-[64px] px-2 pb-1.5 ${
              showMapBackground ? 'border-t border-white/5' : ''
            }`}
          >
            <ElevationProfileBand trackRef={elevationTrackRef} onGlass={showMapBackground} />
          </div>
        )}
      </div>
    </WidgetFrame>
  );
};
