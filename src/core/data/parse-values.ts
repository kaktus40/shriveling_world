/**
 * Strict scalar parsers shared by validation and preparation.
 * Rejects any formatting that `Number()` would coerce silently, and keeps
 * integer/finite checks identical across ingestion stages.
 */

const INTEGER_PATTERN = /^[+-]?\d+$/;
const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Parses a strict base-10 integer cell.
 * @param value - Raw cell text.
 * @returns Safe integer value, or `undefined` when malformed or out of range.
 */
export function parseStrictInteger(value: string): number | undefined {
  if (!INTEGER_PATTERN.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

/**
 * Parses a strict finite decimal cell (no empty, whitespace, NaN, or Infinity).
 * @param value - Raw cell text.
 * @returns Finite number, or `undefined` when malformed or non-finite.
 */
export function parseStrictFinite(value: string): number | undefined {
  if (!DECIMAL_PATTERN.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}
