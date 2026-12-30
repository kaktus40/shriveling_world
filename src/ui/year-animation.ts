/**
 * @module src/ui/year-animation
 * Pure helper functions for temporal year animation playback bounds and speed
 * presets used by the top year bar.
 */

/** Supported temporal animation speeds in years per second. */
export const YEAR_ANIMATION_SPEEDS = [1, 2, 5] as const;

/** Allowed temporal animation speed value (years per second). */
export type YearAnimationSpeed = (typeof YEAR_ANIMATION_SPEEDS)[number];

/**
 * Computes the next year for temporal animation playback, wrapping back to
 * `firstYear` when advancing past `lastYear`.
 *
 * @param currentYear Current active integer year.
 * @param firstYear Dataset minimum year.
 * @param lastYear Dataset maximum year.
 * @param stepYears Integer step increment (>= 1).
 * @returns Next clamped/wrapped integer year in `[firstYear, lastYear]`.
 */
export function advanceAnimationYear(
  currentYear: number,
  firstYear: number,
  lastYear: number,
  stepYears = 1,
): number {
  const minY = Math.min(firstYear, lastYear);
  const maxY = Math.max(firstYear, lastYear);
  if (minY === maxY) return minY;
  const step = Math.max(1, Math.round(stepYears));
  const next = Math.round(currentYear) + step;
  return next > maxY ? minY : Math.max(minY, next);
}

/**
 * Advances a fractional year for smooth continuous temporal animation,
 * wrapping back to `firstYear` when passing `lastYear`.
 */
export function advanceAnimationYearFloat(
  currentYear: number,
  firstYear: number,
  lastYear: number,
  deltaYears: number,
): number {
  const minY = Math.min(firstYear, lastYear);
  const maxY = Math.max(firstYear, lastYear);
  if (minY === maxY) return minY;
  const next = currentYear + Math.max(0, deltaYears);
  return next > maxY ? minY : Math.max(minY, next);
}
