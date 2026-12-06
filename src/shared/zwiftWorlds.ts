export interface ZwiftWorldMeta {
  worldId: number;
  courseId: number;
  name: string;
  slug: string;
  /** Bornes brutes en centimètres (référentiel Zwift / Sauce worldlist.json) */
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  anchorX: number;
  anchorY: number;
  rotateRouteSelect: boolean;
  mapVersion?: number;
}

/** Métadonnées exactes issues de Sauce4Zwift worldlist.json (centimètres) */
export const ZWIFT_WORLDS: Record<number, ZwiftWorldMeta> = {
  1: {
    worldId: 1,
    courseId: 6,
    name: 'Watopia',
    slug: 'watopia',
    minX: -423600,
    maxX: 1270800,
    minY: 0,
    maxY: 1270800,
    anchorX: -400900,
    anchorY: -209700,
    rotateRouteSelect: true,
    mapVersion: 2,
  },
  2: {
    worldId: 2,
    courseId: 2,
    name: 'Richmond',
    slug: 'richmond',
    minX: 0,
    maxX: 847200,
    minY: 0,
    maxY: 847200,
    anchorX: -462300,
    anchorY: -383600,
    rotateRouteSelect: true,
  },
  3: {
    worldId: 3,
    courseId: 7,
    name: 'London',
    slug: 'london',
    minX: 0,
    maxX: 847200,
    minY: 0,
    maxY: 847200,
    anchorX: -67200,
    anchorY: -383900,
    rotateRouteSelect: false,
  },
  4: {
    worldId: 4,
    courseId: 8,
    name: 'New York',
    slug: 'new-york',
    minX: 0,
    maxX: 847200,
    minY: 0,
    maxY: 2541600,
    anchorX: -387400,
    anchorY: -554700,
    rotateRouteSelect: false,
  },
  5: {
    worldId: 5,
    courseId: 9,
    name: 'Innsbruck',
    slug: 'innsbruck',
    minX: 0,
    maxX: 992500,
    minY: 0,
    maxY: 992500,
    anchorX: -342800,
    anchorY: -243700,
    rotateRouteSelect: false,
  },
  6: {
    worldId: 6,
    courseId: 10,
    name: 'Bologna',
    slug: 'bologna',
    minX: 0,
    maxX: 847200,
    minY: 0,
    maxY: 847200,
    anchorX: -637400,
    anchorY: -400700,
    rotateRouteSelect: false,
  },
  7: {
    worldId: 7,
    courseId: 11,
    name: 'Yorkshire',
    slug: 'yorkshire',
    minX: 0,
    maxX: 847200,
    minY: 0,
    maxY: 847200,
    anchorX: -589365,
    anchorY: -380288,
    rotateRouteSelect: false,
  },
  8: {
    worldId: 8,
    courseId: 12,
    name: 'Crit City',
    slug: 'crit-city',
    minX: 0,
    maxX: 423600,
    minY: 0,
    maxY: 423600,
    anchorX: -207100,
    anchorY: -208000,
    rotateRouteSelect: false,
  },
  9: {
    worldId: 9,
    courseId: 13,
    name: 'Makuri Islands',
    slug: 'makuri-islands',
    minX: -423600,
    maxX: 847200,
    minY: -423600,
    maxY: 847200,
    anchorX: -710900,
    anchorY: -346500,
    rotateRouteSelect: false,
  },
  10: {
    worldId: 10,
    courseId: 14,
    name: 'France',
    slug: 'france',
    minX: 207248.1585,
    maxX: 1478498.1585,
    minY: 209392.164,
    maxY: 1480642.164,
    anchorX: -886900,
    anchorY: -820200,
    rotateRouteSelect: false,
  },
  11: {
    worldId: 11,
    courseId: 15,
    name: 'Paris',
    slug: 'paris',
    minX: 0,
    maxX: 847200,
    minY: 0,
    maxY: 847200,
    anchorX: -211800,
    anchorY: -211900,
    rotateRouteSelect: false,
  },
  12: {
    worldId: 12,
    courseId: 16,
    name: 'Gravel Mountain',
    slug: 'gravel-mountain',
    minX: 0,
    maxX: 210500,
    minY: 0,
    maxY: 210500,
    anchorX: -107400,
    anchorY: -314000,
    rotateRouteSelect: false,
  },
  13: {
    worldId: 13,
    courseId: 17,
    name: 'Scotland',
    slug: 'scotland',
    minX: 0,
    maxX: 639800,
    minY: 0,
    maxY: 639800,
    anchorX: -451100,
    anchorY: -320100,
    rotateRouteSelect: false,
  },
};

const COURSE_TO_WORLD_ID: Record<number, number> = Object.values(ZWIFT_WORLDS).reduce<
  Record<number, number>
>((acc, world) => {
  acc[world.courseId] = world.worldId;
  return acc;
}, {});

export function courseIdToWorldId(courseId: number): number {
  return COURSE_TO_WORLD_ID[courseId] ?? (ZWIFT_WORLDS[courseId] ? courseId : 1);
}

/**
 * Convertit des coordonnées monde (wx, wy en mètres) vers le plan carte orienté Nord-en-haut (mx, my en mètres),
 * fidèle à la transformation `.rotated-coordinates` (`rotate(-90deg)`) de Sauce4Zwift.
 */
export function worldMetersToMapXY(
  wx: number,
  wy: number,
  rotateRouteSelect: boolean
): { mx: number; my: number } {
  if (rotateRouteSelect) {
    return { mx: wy, my: -wx };
  }
  return { mx: wx, my: wy };
}

export function worldHeadingToMapHeading(
  worldHeadingRad: number,
  rotateRouteSelect: boolean
): number {
  return rotateRouteSelect ? worldHeadingRad - Math.PI * 0.5 : worldHeadingRad;
}

/** Rectangle exact occupé par l'image de fond de carte dans le plan carte (en mètres) */
export function getWorldMapImageRectMeters(meta: ZwiftWorldMeta): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  return {
    left: (meta.minX + meta.anchorX) / 100,
    top: (meta.minY + meta.anchorY) / 100,
    width: (meta.maxX - meta.minX) / 100,
    height: (meta.maxY - meta.minY) / 100,
  };
}

export interface RawRoadPointMeta {
  straight?: boolean;
  tanIn?: [number, number, number];
  tanOut?: [number, number, number];
}

export type RawRoadVertex = [number, number, number, RawRoadPointMeta?];

export interface RawZwiftRoad {
  id: number;
  isAvailable?: boolean;
  looped?: boolean;
  splineType?: 'CatmullRom' | 'Bezier' | string;
  sports?: string[];
  path: RawRoadVertex[];
}

export interface SplineNode3D {
  end: [number, number, number];
  cp1?: [number, number, number];
  cp2?: [number, number, number];
}

function bezierControl3D(
  a: RawRoadVertex,
  b: RawRoadVertex,
  c: RawRoadVertex,
  smoothing: number
): [number, number, number] {
  const s = 1 - smoothing;
  return [
    b[0] + (a[0] * s + c[0] * smoothing) - a[0],
    b[1] + (a[1] * s + c[1] * smoothing) - a[1],
    b[2] + (a[2] * s + c[2] * smoothing) - a[2],
  ];
}

/**
 * Construit les noeuds cubiques de Bézier d'une route Zwift (en mètres monde),
 * en reproduisant exactement `catmullRomPath` / `cubicBezierPath` + rognage des points fantômes de `curves.mjs`.
 */
export function buildRoadSplineNodesMeters(road: RawZwiftRoad): SplineNode3D[] {
  if (!Array.isArray(road.path) || road.path.length < 3) {
    return [];
  }

  const pts: RawRoadVertex[] = road.looped
    ? [road.path[road.path.length - 1], ...road.path, ...road.path.slice(1, 3)]
    : road.path;

  const isBezier = road.splineType === 'Bezier';
  const rawNodes: SplineNode3D[] = [
    { end: [pts[0][0] / 100, pts[0][1] / 100, (pts[0][2] ?? 0) / 100] },
  ];

  for (let i = 0; i < pts.length - 1; i++) {
    const pPrev = pts[i - 1];
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const p2 = pts[i + 2];
    const meta0 = (!isBezier || i > 0) ? p0[3] : undefined;

    const endMeters: [number, number, number] = [
      p1[0] / 100,
      p1[1] / 100,
      (p1[2] ?? 0) / 100,
    ];

    if (meta0?.straight) {
      rawNodes.push({ end: endMeters });
      continue;
    }

    if (isBezier) {
      const tanOut = p0[3]?.tanOut;
      const tanIn = p1[3]?.tanIn;
      const cp1Cm: [number, number, number] = tanOut
        ? [p0[0] + tanOut[0], p0[1] + tanOut[1], (p0[2] ?? 0) + tanOut[2]]
        : pPrev
          ? bezierControl3D(pPrev, p0, p1, 0.2)
          : [p0[0], p0[1], p0[2] ?? 0];
      const cp2Cm: [number, number, number] = tanIn
        ? [p1[0] + tanIn[0], p1[1] + tanIn[1], (p1[2] ?? 0) + tanIn[2]]
        : p2
          ? bezierControl3D(p2, p1, p0, 0.2)
          : [p1[0], p1[1], p1[2] ?? 0];

      rawNodes.push({
        end: endMeters,
        cp1: [cp1Cm[0] / 100, cp1Cm[1] / 100, cp1Cm[2] / 100],
        cp2: [cp2Cm[0] / 100, cp2Cm[1] / 100, cp2Cm[2] / 100],
      });
    } else {
      const cp1Cm: [number, number, number] = pPrev
        ? [
            (-pPrev[0] + 6 * p0[0] + p1[0]) / 6,
            (-pPrev[1] + 6 * p0[1] + p1[1]) / 6,
            (-(pPrev[2] ?? 0) + 6 * (p0[2] ?? 0) + (p1[2] ?? 0)) / 6,
          ]
        : [p0[0], p0[1], p0[2] ?? 0];
      const cp2Cm: [number, number, number] = p2
        ? [
            (p0[0] + 6 * p1[0] - p2[0]) / 6,
            (p0[1] + 6 * p1[1] - p2[1]) / 6,
            ((p0[2] ?? 0) + 6 * (p1[2] ?? 0) - (p2[2] ?? 0)) / 6,
          ]
        : [p1[0], p1[1], p1[2] ?? 0];

      rawNodes.push({
        end: endMeters,
        cp1: [cp1Cm[0] / 100, cp1Cm[1] / 100, cp1Cm[2] / 100],
        cp2: [cp2Cm[0] / 100, cp2Cm[1] / 100, cp2Cm[2] / 100],
      });
    }
  }

  // Rogne les extrémités fantômes (identique à CurvePath.toSVGPath({ includeEdges: false }))
  if (rawNodes.length < 3) {
    return [];
  }
  const trimmed = rawNodes.slice(1, rawNodes.length - 1);
  if (trimmed.length > 0) {
    trimmed[0] = { end: trimmed[0].end };
  }
  return trimmed;
}

export function evalCubic1D(
  t: number,
  a: number,
  b: number,
  c: number,
  d: number
): number {
  const inv = 1 - t;
  return (
    inv * inv * inv * a +
    3 * inv * inv * t * b +
    3 * inv * t * t * c +
    t * t * t * d
  );
}

export interface CircuitSamplePoint {
  x: number;
  y: number;
  altitude: number;
  heading: number;
  grade: number;
}

export interface LoopedTrackSampler {
  totalLengthMeters: number;
  sampleAtDistance: (distanceMeters: number) => CircuitSamplePoint;
}

/**
 * Crée un échantillonneur paramétré par longueur d'arc réelle (en mètres) à partir d'une route bouclée Zwift.
 */
export function createLoopedRoadSampler(road: RawZwiftRoad): LoopedTrackSampler | null {
  const nodes = buildRoadSplineNodesMeters(road);
  if (nodes.length < 2) {
    return null;
  }

  const vertices: Array<{ x: number; y: number; z: number; cumDist: number }> = [
    { x: nodes[0].end[0], y: nodes[0].end[1], z: nodes[0].end[2], cumDist: 0 },
  ];

  let runningDist = 0;
  const subSteps = 12;

  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1].end;
    const curr = nodes[i];
    if (curr.cp1 && curr.cp2) {
      for (let s = 1; s <= subSteps; s++) {
        const t = s / subSteps;
        const x = evalCubic1D(t, prev[0], curr.cp1[0], curr.cp2[0], curr.end[0]);
        const y = evalCubic1D(t, prev[1], curr.cp1[1], curr.cp2[1], curr.end[1]);
        const z = evalCubic1D(t, prev[2], curr.cp1[2], curr.cp2[2], curr.end[2]);
        const lastV = vertices[vertices.length - 1];
        const step = Math.hypot(x - lastV.x, y - lastV.y);
        if (step > 0.05) {
          runningDist += step;
          vertices.push({ x, y, z, cumDist: runningDist });
        }
      }
    } else {
      const lastV = vertices[vertices.length - 1];
      const step = Math.hypot(curr.end[0] - lastV.x, curr.end[1] - lastV.y);
      if (step > 0.05) {
        runningDist += step;
        vertices.push({
          x: curr.end[0],
          y: curr.end[1],
          z: curr.end[2],
          cumDist: runningDist,
        });
      }
    }
  }

  if (runningDist < 50 || vertices.length < 4) {
    return null;
  }

  const totalLengthMeters = runningDist;

  const interpRaw = (dist: number): { x: number; y: number; z: number } => {
    const d = ((dist % totalLengthMeters) + totalLengthMeters) % totalLengthMeters;
    let lo = 0;
    let hi = vertices.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (vertices[mid].cumDist <= d) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    const v0 = vertices[lo];
    const v1 = vertices[hi];
    const span = Math.max(0.001, v1.cumDist - v0.cumDist);
    const ratio = Math.min(1, Math.max(0, (d - v0.cumDist) / span));
    return {
      x: v0.x + (v1.x - v0.x) * ratio,
      y: v0.y + (v1.y - v0.y) * ratio,
      z: v0.z + (v1.z - v0.z) * ratio,
    };
  };

  return {
    totalLengthMeters,
    sampleAtDistance: (distanceMeters: number): CircuitSamplePoint => {
      const p0 = interpRaw(distanceMeters);
      const p1 = interpRaw(distanceMeters + 3.0);
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const dz = p1.z - p0.z;
      const horiz = Math.max(0.05, Math.hypot(dx, dy));
      return {
        x: p0.x,
        y: p0.y,
        altitude: p0.z,
        heading: Math.atan2(dy, dx),
        grade: Math.max(-18, Math.min(20, (dz / horiz) * 100)),
      };
    },
  };
}

/** Circuit paramétrique de repli si les fichiers public/maps/worlds ne sont pas présents */
export const MOCK_CIRCUIT_LENGTH_M = 2400;

function evalFallbackCircuit(phi: number): { x: number; y: number; z: number } {
  const x =
    390 * Math.cos(phi) +
    85 * Math.cos(2 * phi - 0.4) -
    42 * Math.sin(3 * phi);
  const y =
    255 * Math.sin(phi) +
    68 * Math.sin(2 * phi + 0.3) +
    32 * Math.cos(3 * phi);
  const climbBell = Math.exp(-3.4 * (1 - Math.cos(phi - 1.15)));
  const z = 14 + 44 * climbBell + 5.5 * Math.sin(2 * phi);
  return { x, y, z };
}

export function sampleMockCircuit(distanceMeters: number): CircuitSamplePoint {
  const wrapped =
    ((distanceMeters % MOCK_CIRCUIT_LENGTH_M) + MOCK_CIRCUIT_LENGTH_M) %
    MOCK_CIRCUIT_LENGTH_M;
  const phi = (wrapped / MOCK_CIRCUIT_LENGTH_M) * Math.PI * 2;
  const phiNext =
    (((wrapped + 2.0) % MOCK_CIRCUIT_LENGTH_M) / MOCK_CIRCUIT_LENGTH_M) *
    Math.PI *
    2;

  const p0 = evalFallbackCircuit(phi);
  const p1 = evalFallbackCircuit(phiNext);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const horiz = Math.max(0.01, Math.hypot(dx, dy));

  return {
    x: p0.x,
    y: p0.y,
    altitude: p0.z,
    heading: Math.atan2(dy, dx),
    grade: Math.max(-14, Math.min(16, (dz / horiz) * 100)),
  };
}
