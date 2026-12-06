import type { MiniMapZoom } from '../../shared/types';
import {
  MOCK_CIRCUIT_LENGTH_M,
  ZWIFT_WORLDS,
  buildRoadSplineNodesMeters,
  courseIdToWorldId,
  getWorldMapImageRectMeters,
  sampleMockCircuit,
  worldHeadingToMapHeading,
  worldMetersToMapXY,
  type RawZwiftRoad,
  type ZwiftWorldMeta,
} from '../../shared/zwiftWorlds';

export {
  MOCK_CIRCUIT_LENGTH_M,
  ZWIFT_WORLDS,
  courseIdToWorldId,
  getWorldMapImageRectMeters,
  sampleMockCircuit,
  worldHeadingToMapHeading,
  worldMetersToMapXY,
  type ZwiftWorldMeta,
};

export interface CompiledMapSegment {
  endMx: number;
  endMy: number;
  cp1Mx?: number;
  cp1My?: number;
  cp2Mx?: number;
  cp2My?: number;
}

export interface CompiledMapRoad {
  id: number;
  startMx: number;
  startMy: number;
  segments: CompiledMapSegment[];
  minMx: number;
  maxMx: number;
  minMy: number;
  maxMy: number;
}

const dynamicWorldMetaCache = new Map<number, ZwiftWorldMeta>();
let worldListLoaded = false;
let worldListPromise: Promise<void> | null = null;

function ensureWorldListLoaded(): void {
  if (typeof window === 'undefined' || worldListLoaded || worldListPromise) {
    return;
  }

  worldListPromise = fetch('./maps/worldlist.json')
    .then(async (resp) => {
      if (!resp.ok) {
        console.warn(
          `[MiniMap] Impossible de charger ./maps/worldlist.json (HTTP ${resp.status}). Utilisation des métadonnées embarquées.`
        );
        return;
      }
      const rawList = (await resp.json()) as Array<{
        worldId?: number;
        courseId?: number;
        name?: string;
        minX?: number;
        maxX?: number;
        minY?: number;
        maxY?: number;
        anchorX?: number;
        anchorY?: number;
        rotateRouteSelect?: number | boolean;
        mapVersion?: number;
      }>;
      if (!Array.isArray(rawList)) return;

      for (const item of rawList) {
        if (!item.worldId || item.worldId <= 0) continue;
        const fallback = ZWIFT_WORLDS[item.worldId];
        dynamicWorldMetaCache.set(item.worldId, {
          worldId: item.worldId,
          courseId: item.courseId ?? fallback?.courseId ?? item.worldId,
          name: item.name ?? fallback?.name ?? `World #${item.worldId}`,
          slug: fallback?.slug ?? `world-${item.worldId}`,
          minX: item.minX ?? fallback?.minX ?? -400000,
          maxX: item.maxX ?? fallback?.maxX ?? 400000,
          minY: item.minY ?? fallback?.minY ?? -400000,
          maxY: item.maxY ?? fallback?.maxY ?? 400000,
          anchorX: item.anchorX ?? fallback?.anchorX ?? 0,
          anchorY: item.anchorY ?? fallback?.anchorY ?? 0,
          rotateRouteSelect:
            item.rotateRouteSelect !== undefined
              ? Boolean(item.rotateRouteSelect)
              : (fallback?.rotateRouteSelect ?? false),
          mapVersion: item.mapVersion ?? fallback?.mapVersion,
        });
      }
      worldListLoaded = true;
    })
    .catch((err) => {
      console.warn('[MiniMap] Erreur lors du chargement de ./maps/worldlist.json :', err);
    });
}

export function getZwiftWorld(worldId: number): ZwiftWorldMeta {
  ensureWorldListLoaded();
  return (
    dynamicWorldMetaCache.get(worldId) ??
    ZWIFT_WORLDS[worldId] ?? {
      ...ZWIFT_WORLDS[1],
      worldId,
      name: worldId > 0 ? `World #${worldId}` : 'Watopia',
    }
  );
}

/** Rayon visible en mètres autour du joueur selon le niveau de zoom */
export function getZoomRadiusMeters(zoom: MiniMapZoom): number {
  switch (zoom) {
    case 'close':
      return 165;
    case 'medium':
      return 380;
    case 'far':
      return 850;
  }
}

type RoadsCacheEntry =
  | { status: 'loading' }
  | { status: 'ready'; roads: CompiledMapRoad[]; raw: RawZwiftRoad[] }
  | { status: 'missing' };

const worldRoadsCache = new Map<number, RoadsCacheEntry>();

function compileRoadsForWorld(
  rawRoads: RawZwiftRoad[],
  rotateRouteSelect: boolean
): CompiledMapRoad[] {
  const compiled: CompiledMapRoad[] = [];

  for (const road of rawRoads) {
    if (road.isAvailable === false) {
      continue;
    }
    if (
      Array.isArray(road.sports) &&
      !road.sports.includes('cycling') &&
      !road.sports.includes('running')
    ) {
      continue;
    }

    const nodes = buildRoadSplineNodesMeters(road);
    if (nodes.length < 2) {
      continue;
    }

    const startPt = worldMetersToMapXY(nodes[0].end[0], nodes[0].end[1], rotateRouteSelect);
    let minMx = startPt.mx;
    let maxMx = startPt.mx;
    let minMy = startPt.my;
    let maxMy = startPt.my;

    const expandBounds = (mx: number, my: number): void => {
      if (mx < minMx) minMx = mx;
      if (mx > maxMx) maxMx = mx;
      if (my < minMy) minMy = my;
      if (my > maxMy) maxMy = my;
    };

    const segments: CompiledMapSegment[] = [];
    for (let i = 1; i < nodes.length; i++) {
      const n = nodes[i];
      const end = worldMetersToMapXY(n.end[0], n.end[1], rotateRouteSelect);
      expandBounds(end.mx, end.my);

      if (n.cp1 && n.cp2) {
        const cp1 = worldMetersToMapXY(n.cp1[0], n.cp1[1], rotateRouteSelect);
        const cp2 = worldMetersToMapXY(n.cp2[0], n.cp2[1], rotateRouteSelect);
        expandBounds(cp1.mx, cp1.my);
        expandBounds(cp2.mx, cp2.my);
        segments.push({
          endMx: end.mx,
          endMy: end.my,
          cp1Mx: cp1.mx,
          cp1My: cp1.my,
          cp2Mx: cp2.mx,
          cp2My: cp2.my,
        });
      } else {
        segments.push({
          endMx: end.mx,
          endMy: end.my,
        });
      }
    }

    compiled.push({
      id: road.id,
      startMx: startPt.mx,
      startMy: startPt.my,
      segments,
      minMx,
      maxMx,
      minMy,
      maxMy,
    });
  }

  return compiled;
}

/**
 * Retourne les routes vectorielles compilées du monde Zwift demandé (chargées depuis `./maps/worlds/${worldId}/roads.json`).
 */
export function getWorldCompiledRoads(worldId: number): CompiledMapRoad[] | null {
  if (typeof window === 'undefined' || worldId <= 0) {
    return null;
  }

  const cached = worldRoadsCache.get(worldId);
  if (cached) {
    return cached.status === 'ready' ? cached.roads : null;
  }

  worldRoadsCache.set(worldId, { status: 'loading' });
  const roadsUrl = `./maps/worlds/${worldId}/roads.json`;

  void fetch(roadsUrl)
    .then(async (resp) => {
      if (!resp.ok) {
        console.warn(
          `[MiniMap] Fichier de routes introuvable pour le monde #${worldId} (${roadsUrl}, HTTP ${resp.status}).`
        );
        worldRoadsCache.set(worldId, { status: 'missing' });
        return;
      }
      const rawRoads = (await resp.json()) as RawZwiftRoad[];
      if (!Array.isArray(rawRoads)) {
        worldRoadsCache.set(worldId, { status: 'missing' });
        return;
      }
      const meta = getZwiftWorld(worldId);
      const compiled = compileRoadsForWorld(rawRoads, meta.rotateRouteSelect);
      worldRoadsCache.set(worldId, { status: 'ready', roads: compiled, raw: rawRoads });
    })
    .catch((err) => {
      console.warn(
        `[MiniMap] Échec du chargement des routes du monde #${worldId} (${roadsUrl}) :`,
        err
      );
      worldRoadsCache.set(worldId, { status: 'missing' });
    });

  return null;
}

/**
 * Retourne les routes brutes (avec altitude z) du monde demandé, partageant le même cache que la Mini-Map.
 * Déclenche le chargement si nécessaire et renvoie null tant qu'il n'est pas terminé.
 */
export function getWorldRawRoads(worldId: number): RawZwiftRoad[] | null {
  getWorldCompiledRoads(worldId);
  const cached = worldRoadsCache.get(worldId);
  return cached?.status === 'ready' ? cached.raw : null;
}

type MapImageCacheEntry =
  | { status: 'loading' }
  | { status: 'ready'; img: HTMLImageElement }
  | { status: 'missing' };

const mapImageCache = new Map<number, MapImageCacheEntry>();

/**
 * Charge l'image de fond du monde (`./maps/world_${worldId}.webp` puis repli `.png`).
 * Logue un avertissement clair dans la console si l'image est absente.
 */
export function getOptionalWorldMapImage(worldId: number): HTMLImageElement | null {
  if (typeof window === 'undefined' || worldId <= 0) {
    return null;
  }

  const cached = mapImageCache.get(worldId);
  if (cached) {
    return cached.status === 'ready' ? cached.img : null;
  }

  mapImageCache.set(worldId, { status: 'loading' });

  const candidates = [
    `./maps/world_${worldId}.webp`,
    `./maps/world_${worldId}.png`,
  ];

  const tryCandidate = (index: number): void => {
    if (index >= candidates.length) {
      console.warn(
        `[MiniMap] Image de fond manquante pour le monde #${worldId} (recherché : ${candidates.join(', ')}). Exécutez "npm run fetch:maps".`
      );
      mapImageCache.set(worldId, { status: 'missing' });
      return;
    }

    const img = new Image();
    img.onload = () => {
      mapImageCache.set(worldId, { status: 'ready', img });
    };
    img.onerror = () => {
      tryCandidate(index + 1);
    };
    img.src = candidates[index];
  };

  tryCandidate(0);
  return null;
}

let cachedFallbackLoopRoad: CompiledMapRoad | null = null;

/** Boucle vectorielle complète de repli (devant et derrière le joueur) si roads.json n'est pas disponible */
export function getFallbackMockCompiledRoad(rotateRouteSelect: boolean): CompiledMapRoad {
  if (cachedFallbackLoopRoad) {
    return cachedFallbackLoopRoad;
  }

  const stepCount = 240;
  const firstRaw = sampleMockCircuit(0);
  const firstMap = worldMetersToMapXY(firstRaw.x, firstRaw.y, rotateRouteSelect);

  let minMx = firstMap.mx;
  let maxMx = firstMap.mx;
  let minMy = firstMap.my;
  let maxMy = firstMap.my;
  const segments: CompiledMapSegment[] = [];

  for (let i = 1; i <= stepCount; i++) {
    const p = sampleMockCircuit((i / stepCount) * MOCK_CIRCUIT_LENGTH_M);
    const mp = worldMetersToMapXY(p.x, p.y, rotateRouteSelect);
    if (mp.mx < minMx) minMx = mp.mx;
    if (mp.mx > maxMx) maxMx = mp.mx;
    if (mp.my < minMy) minMy = mp.my;
    if (mp.my > maxMy) maxMy = mp.my;
    segments.push({ endMx: mp.mx, endMy: mp.my });
  }

  cachedFallbackLoopRoad = {
    id: 0,
    startMx: firstMap.mx,
    startMy: firstMap.my,
    segments,
    minMx,
    maxMx,
    minMy,
    maxMy,
  };
  return cachedFallbackLoopRoad;
}
