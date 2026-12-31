/**
 * @module src/core/data/validation-helpers
 * Shared strict primitive parsers and diagnostic helpers for dataset CSV
 * validation (`validation.ts` and `validation-enrichment.ts`).
 */

import type { CsvDiagnostic } from "../../contracts/index.js";
import type { ParsedCsvTable } from "./csv-parser.js";

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;

/** Parses a strict 32-bit signed integer without trailing garbage or float coercion. */
export function parseStrictInt32(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < INT32_MIN || num > INT32_MAX) {
    return null;
  }
  return num;
}

/** Parses a strict finite number without accepting empty strings or `NaN`/`Infinity`. */
export function parseStrictFinite(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

/** Builds a normalized header-name to column-index lookup map. */
export function colIndexMap(table: ParsedCsvTable): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < table.normalizedHeaders.length; i += 1) {
    map.set(table.normalizedHeaders[i], i);
  }
  return map;
}

/** Appends a fatal error diagnostic. */
export function pushError(
  diagnostics: CsvDiagnostic[],
  file: string,
  line: number,
  column: string,
  value: string,
  message: string,
): void {
  diagnostics.push({ level: "error", message, file, line, column, value });
}

/** Appends a non-fatal warning diagnostic. */
export function pushWarning(
  warnings: CsvDiagnostic[],
  file: string,
  line: number,
  column: string,
  value: string,
  message: string,
): void {
  warnings.push({ level: "warning", message, file, line, column, value });
}
