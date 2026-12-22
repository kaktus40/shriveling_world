/**
 * @module src/core/data/enrichment-index
 * Builds compact CSR typed-array lookup tables for optional enrichment CSVs
 * sorted by filename (`REQ-GEN-003`), avoiding per-city heavyweight instances.
 */

import type { ValidatedEnrichmentTable } from "./validation.js";

/** Indexed enrichment table backed by CSR offsets/counts per dense cityIndex. */
export interface IndexedEnrichmentTable {
  readonly fileName: string;
  readonly headers: readonly string[];
  readonly hasYearColumn: boolean;
  readonly cityOffsets: Uint32Array;
  readonly cityCounts: Uint32Array;
  readonly rows: readonly (readonly string[])[];
}

/** Collection of all enrichment tables sorted by filename. */
export interface EnrichmentIndex {
  readonly tables: readonly IndexedEnrichmentTable[];
}

/**
 * Indexes validated enrichment tables into compact CSR arrays keyed by `cityIndex`.
 *
 * @param validatedTables - Validated enrichment tables.
 * @param cityIndexByCode - Map from `cityCode` to dense `cityIndex`.
 * @param cityCount - Total number of cities.
 * @returns Compact `EnrichmentIndex`.
 */
export function buildEnrichmentIndex(
  validatedTables: readonly ValidatedEnrichmentTable[],
  cityIndexByCode: ReadonlyMap<number, number>,
  cityCount: number,
): EnrichmentIndex {
  const sortedTables = [...validatedTables].sort((a, b) =>
    a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : 0,
  );

  const tables: IndexedEnrichmentTable[] = [];

  for (const table of sortedTables) {
    const cityCounts = new Uint32Array(cityCount);
    const cityOffsets = new Uint32Array(cityCount);

    for (const row of table.rows) {
      const idx = cityIndexByCode.get(row.cityCode);
      if (idx !== undefined) {
        cityCounts[idx] += 1;
      }
    }

    let cursor = 0;
    for (let c = 0; c < cityCount; c += 1) {
      cityOffsets[c] = cursor;
      cursor += cityCounts[c];
    }

    const writeCursor = new Uint32Array(cityOffsets);
    const orderedRows: (readonly string[])[] = new Array(cursor);

    for (const row of table.rows) {
      const idx = cityIndexByCode.get(row.cityCode);
      if (idx !== undefined) {
        const slot = writeCursor[idx];
        orderedRows[slot] = row.cells;
        writeCursor[idx] = slot + 1;
      }
    }

    tables.push({
      fileName: table.fileName,
      headers: table.headers,
      hasYearColumn: table.hasYearColumn,
      cityOffsets,
      cityCounts,
      rows: orderedRows,
    });
  }

  return { tables };
}

/**
 * Returns the read-only enrichment cell rows for a given table and city index.
 *
 * @param index - Enrichment index.
 * @param tableIndex - Table index in `index.tables`.
 * @param cityIndex - Dense city index.
 * @returns Slice of source cell arrays for the city.
 */
export function getCityEnrichmentRows(
  index: EnrichmentIndex,
  tableIndex: number,
  cityIndex: number,
): readonly (readonly string[])[] {
  const table = index.tables[tableIndex];
  if (!table || cityIndex < 0 || cityIndex >= table.cityOffsets.length) {
    return [];
  }
  const start = table.cityOffsets[cityIndex];
  const count = table.cityCounts[cityIndex];
  return table.rows.slice(start, start + count);
}
