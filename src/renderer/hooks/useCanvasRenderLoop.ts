import { useEffect, useRef, type MutableRefObject } from 'react';

export type CanvasDrawFn = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  nowMs: number,
  dtSec: number
) => void;

/**
 * Boucle de rendu Canvas HiDPI (devicePixelRatio + ResizeObserver + requestAnimationFrame).
 * `draw` est lu via une ref : il peut changer à chaque render sans relancer la boucle.
 */
export function useCanvasRenderLoop(
  draw: CanvasDrawFn
): {
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  containerRef: MutableRefObject<HTMLDivElement | null>;
} {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const drawRef = useRef<CanvasDrawFn>(draw);
  drawRef.current = draw;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = { width: 0, height: 0, dpr: 1 };

    const syncSize = (): void => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const cssW = Math.max(1, Math.floor(rect.width));
      const cssH = Math.max(1, Math.floor(rect.height));
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      size.width = cssW;
      size.height = cssH;
      size.dpr = dpr;
    };

    syncSize();
    const observer = new ResizeObserver(syncSize);
    observer.observe(container);

    let rafId = 0;
    let prev = performance.now();

    const frame = (now: number): void => {
      rafId = window.requestAnimationFrame(frame);
      const dtSec = Math.min(0.1, Math.max(0.001, (now - prev) / 1000));
      prev = now;

      if (Math.max(1, window.devicePixelRatio || 1) !== size.dpr) syncSize();
      if (size.width <= 4 || size.height <= 4) return;

      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      ctx.clearRect(0, 0, size.width, size.height);
      drawRef.current(ctx, size.width, size.height, now, dtSec);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  return { canvasRef, containerRef };
}
