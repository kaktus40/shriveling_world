/**
 * @module src/core/data/validation-enrichment
 * Enrichment table validation helper extracted from `validation.ts`
 * (`REQ-DATA-003`, `REQ-DATA-005`) to keep validation modules under 600 lines.
 */

import type { CsvDiagnostic } from "../../contracts/index.js";
import type { ParsedCsvTable } from "./csv-parser.js";
import type { ValidatedEnrichmentTable } from "./validation.js";
import {
  colIndexMap,
  parseStrictInt32,
  pushError,
  pushWarning,
} from "./validation-helpers.js";

/**
 * Validates optional enrichment CSV tables against known city codes and
 * optional year keys without silent coercion.
 */
export function validateEnrichmentTables(
  tables: readonly ParsedCsvTable[],
  knownCityCodes: ReadonlySet<number>,
  diagnostics: CsvDiagnostic[],
  lenient = false,
  warnings: CsvDiagnostic[] = [],
): ValidatedEnrichmentTable[] {
  const enrichments: ValidatedEnrichmentTable[] = [];

  for (const table of tables) {
    const cols = colIndexMap(table);
    const eCityIdx = cols.get("citycode") as number;
    const eYearIdx = cols.get("year");
    const hasYearColumn = eYearIdx !== undefined;
    const seenKeys = new Set<string>();
    const validatedRows: {
      cityCode: number;
      year?: number;
      cells: readonly string[];
    }[] = [];

    for (let i = 0; i < table.rows.length; i += 1) {
      const row = table.rows[i];
      const line = i + 2;
      const cityCode = parseStrictInt32(row[eCityIdx]);
      if (cityCode === null || !knownCityCodes.has(cityCode)) {
        if (lenient) {
          pushWarning(
            warnings,
            table.fileName,
            line,
            "cityCode",
            row[eCityIdx] ?? "",
            "Row skipped (annulled): unknown enrichment cityCode",
          );
        } else {
          pushError(
            diagnostics,
            table.fileName,
            line,
            "cityCode",
            row[eCityIdx] ?? "",
            "Unknown enrichment cityCode",
          );
        }
        continue;
      }
      let year: number | undefined;
      if (eYearIdx !== undefined) {
        const parsedYear = parseStrictInt32(row[eYearIdx]);
        if (parsedYear === null) {
          pushError(
            diagnostics,
            table.fileName,
            line,
            "year",
            row[eYearIdx] ?? "",
            "Invalid int32 enrichment year",
          );
          continue;
        }
        year = parsedYear;
      }

      const key = year !== undefined ? `${cityCode}:${year}` : `${cityCode}`;
      if (seenKeys.has(key)) {
        pushError(
          diagnostics,
          table.fileName,
          line,
          "cityCode",
          row[eCityIdx] ?? "",
          `Duplicate enrichment key "${key}"`,
        );
        continue;
      }
      seenKeys.add(key);
      validatedRows.push({ cityCode, year, cells: row });
    }

    enrichments.push({
      fileName: table.fileName,
      headers: table.headers,
      hasYearColumn,
      rows: validatedRows,
    });
  }

  return enrichments;
}
