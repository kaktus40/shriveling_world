/**
 * @module src/ui/time-scale
 * Pure helpers for computing zoom-reactive time-space scale graduations
 * in hours and minutes from `metersPerPixel` and annual `SMax` (`vMaxKph`).
 */

/** Computed time-space scale bar ticks and dimensions. */
export interface TimeSpaceScaleLayout {
  readonly widthPx: number;
  readonly totalMinutes: number;
  readonly ticks: readonly { readonly xPx: number; readonly label: string }[];
}

const NICE_MINUTES = [
  5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300, 600, 1200, 1800, 3000, 6000,
  12000, 30000,
] as const;

/** Formats a duration in minutes cleanly as `min` or `h` + `min`. */
export function formatTimeScaleDuration(minutes: number): string {
  if (minutes === 0) return "0";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  if (Number.isInteger(hours)) return `${hours} h`;
  const h = Math.floor(hours);
  const m = Math.round(minutes - h * 60);
  return m > 0 ? `${h}h${String(m).padStart(2, "0")}` : `${h} h`;
}

/**
 * Selects a human-readable time-space scale bar duration (`widthPx` in `[75, 220]`)
 * and 5 evenly spaced tick labels from `metersPerPixel` and `vMaxKph`.
 */
export function computeTimeScaleTicks(
  metersPerPixel: number,
  vMaxKph: number,
  scaleMultiplier = 1,
): TimeSpaceScaleLayout {
  const safeMpp = Math.max(1, metersPerPixel);
  const safeVMaxMps = Math.max(1, vMaxKph / 3.6);
  const minutesPerPixel = safeMpp / safeVMaxMps / 60;
  const mult = Math.max(0.35, Math.min(4, scaleMultiplier));
  const targetMinutes = minutesPerPixel * 140 * mult;

  let chosen = NICE_MINUTES[NICE_MINUTES.length - 1];
  for (const cand of NICE_MINUTES) {
    if (cand >= targetMinutes * 0.85) {
      chosen = cand;
      break;
    }
  }

  const widthPx = Math.max(60, Math.min(480, chosen / minutesPerPixel));
  const steps = 4;
  const ticks = Array.from({ length: steps + 1 }, (_, i) => {
    const frac = i / steps;
    return {
      xPx: frac * widthPx,
      label: formatTimeScaleDuration(chosen * frac),
    };
  });

  return { widthPx, totalMinutes: chosen, ticks };
}
