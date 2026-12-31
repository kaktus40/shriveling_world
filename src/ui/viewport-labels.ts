/**
 * @module src/ui/viewport-labels
 * 2D canvas overlay manager for city labels and cross-section pin markers
 * extracted from `viewport-runtime.ts` (`LOT-21`).
 */

export interface ViewportLabelOverlayHandle {
  ensureContext(hostCanvas: HTMLCanvasElement): CanvasRenderingContext2D | null;
  getCanvas(): HTMLCanvasElement | null;
  clear(): void;
  dispose(): void;
}

/** Creates a 2D label overlay canvas controller attached over `hostCanvas`. */
export function createViewportLabelOverlay(): ViewportLabelOverlayHandle {
  let labelCanvas: HTMLCanvasElement | null = null;
  let labelCtx: CanvasRenderingContext2D | null = null;

  return {
    ensureContext(hostCanvas) {
      if (labelCtx) return labelCtx;
      const parent = hostCanvas.parentElement;
      if (!parent) return null;
      labelCanvas = document.createElement("canvas");
      labelCanvas.style.position = "absolute";
      labelCanvas.style.inset = "0";
      labelCanvas.style.width = "100%";
      labelCanvas.style.height = "100%";
      labelCanvas.style.pointerEvents = "none";
      parent.appendChild(labelCanvas);
      labelCtx = labelCanvas.getContext("2d");
      return labelCtx;
    },
    getCanvas() {
      return labelCanvas;
    },
    clear() {
      if (labelCanvas && labelCtx) {
        labelCtx.clearRect(0, 0, labelCanvas.width, labelCanvas.height);
      }
    },
    dispose() {
      labelCanvas?.remove();
      labelCanvas = null;
      labelCtx = null;
    },
  };
}
