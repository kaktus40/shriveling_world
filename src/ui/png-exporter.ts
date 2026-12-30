/**
 * @module src/ui/png-exporter
 * High-resolution PNG compositor combining the WebGL 3D capture with optional
 * vector HUD overlays (`YearBadge`, `TimeSpaceScale`, `ArcsLegend`) and CC-BY
 * attribution footer (`CC-BY — Software: F. Abdou | Data: A. L'Hostis`).
 */

import { CC_BY_ATTRIBUTION } from "./article-preset.js";
import { getDefaultModeColor, type ModeCurveShape } from "./shell-state.js";
import { computeTimeScaleTicks } from "./time-scale.js";
import type { YearAngleMetrics } from "./viewport-runtime.js";

export interface HighResPngOptions {
  readonly baseImageDataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly scaleFactor: 1 | 2 | 4;
  readonly includeOverlays: boolean;
  readonly includeAttribution: boolean;
  readonly year: number;
  readonly angleMetrics: YearAngleMetrics | null;
  readonly metersPerPixel: number;
  readonly modeColors: Readonly<Record<number, string>>;
  readonly modeCurveShapes: Readonly<Record<number, ModeCurveShape>>;
  readonly defaultCurveShape: ModeCurveShape;
  readonly showYearBadge: boolean;
  readonly showTimeScale: boolean;
  readonly showArcsLegend: boolean;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Composites the captured 3D WebGL image with optional HUD cards and CC-BY
 * attribution at the requested scale factor, returning a PNG `Blob`.
 */
export async function composeHighResPng(
  options: HighResPngOptions,
): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode captured 3D frame"));
    el.src = options.baseImageDataUrl;
  });

  const s = options.scaleFactor;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(options.width));
  canvas.height = Math.max(1, Math.round(options.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable for PNG composition");
  }

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.scale(s, s);
  const logicalW = canvas.width / s;
  const logicalH = canvas.height / s;

  if (options.includeOverlays) {
    // 1. Year badge (top-right)
    if (options.showYearBadge) {
      const bw = 104;
      const bh = 54;
      const bx = logicalW - bw - 20;
      const by = 20;
      ctx.fillStyle = "rgba(15, 23, 42, 0.75)";
      drawRoundedRect(ctx, bx, by, bw, bh, 8);
      ctx.fill();
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "600 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("YEAR", bx + bw / 2, by + 16);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 26px sans-serif";
      ctx.fillText(String(options.year), bx + bw / 2, by + 44);
    }

    // 2. Time-space scale (bottom-left)
    if (options.showTimeScale && options.angleMetrics) {
      const ticks = computeTimeScaleTicks(
        options.metersPerPixel,
        options.angleMetrics.vMaxKph,
      );
      const sw = ticks.widthPx + 34;
      const sh = 56;
      const sx = 20;
      const sy = logicalH - sh - 20;
      ctx.fillStyle = "rgba(15, 23, 42, 0.75)";
      drawRoundedRect(ctx, sx, sy, sw, sh, 8);
      ctx.fill();
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 10px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("Time-Space Scale (SMax)", sx + 10, sy + 15);
      const barX = sx + 14;
      const barY = sy + 28;
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(barX, barY);
      ctx.lineTo(barX + ticks.widthPx, barY);
      ctx.stroke();
      ctx.font = "500 9px sans-serif";
      ctx.textAlign = "center";
      for (const tick of ticks.ticks) {
        const tx = barX + tick.xPx;
        ctx.beginPath();
        ctx.moveTo(tx, barY - 4);
        ctx.lineTo(tx, barY + 4);
        ctx.stroke();
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(tick.label, tx, barY + 16);
      }
    }

    // 3. Arcs legend (bottom-left above scale, or bottom-right)
    if (options.showArcsLegend && options.angleMetrics) {
      const activeModes = options.angleMetrics.modeSpeeds
        .filter((m) => {
          const shape =
            options.modeCurveShapes[m.code] ?? options.defaultCurveShape;
          return m.speedKph !== null && shape !== "ignore";
        })
        .sort((a, b) => (b.speedKph ?? 0) - (a.speedKph ?? 0));
      if (activeModes.length > 0) {
        const lw = 210;
        const lh = 26 + activeModes.length * 18;
        const lx = 20;
        const ly = logicalH - lh - (options.showTimeScale ? 88 : 20);
        ctx.fillStyle = "rgba(15, 23, 42, 0.75)";
        drawRoundedRect(ctx, lx, ly, lw, lh, 8);
        ctx.fill();
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "600 10px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText("Transport Modes", lx + 10, ly + 16);
        activeModes.forEach((m, idx) => {
          const ry = ly + 31 + idx * 18;
          ctx.strokeStyle =
            options.modeColors[m.code] ??
            getDefaultModeColor(m.code, m.terrestrial, m.isRoad);
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(lx + 10, ry - 3);
          ctx.lineTo(lx + 26, ry - 3);
          ctx.stroke();
          ctx.fillStyle = "#f8fafc";
          ctx.font = "500 11px sans-serif";
          ctx.textAlign = "left";
          ctx.fillText(m.name, lx + 34, ry);
          ctx.textAlign = "right";
          ctx.fillStyle = "#cbd5e1";
          ctx.fillText(`${Math.round(m.speedKph ?? 0)} km/h`, lx + lw - 10, ry);
        });
      }
    }
  }

  // 4. CC-BY Attribution footer
  if (options.includeAttribution) {
    ctx.font = "500 11px sans-serif";
    const textW = ctx.measureText(CC_BY_ATTRIBUTION).width;
    const pw = textW + 18;
    const ph = 22;
    const px = logicalW - pw - 16;
    const py = logicalH - ph - 14;
    ctx.fillStyle = "rgba(15, 23, 42, 0.68)";
    drawRoundedRect(ctx, px, py, pw, ph, 5);
    ctx.fill();
    ctx.fillStyle = "#f1f5f9";
    ctx.textAlign = "left";
    ctx.fillText(CC_BY_ATTRIBUTION, px + 9, py + 15);
  }
  ctx.restore();

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to encode PNG blob"));
    }, "image/png");
  });
}
