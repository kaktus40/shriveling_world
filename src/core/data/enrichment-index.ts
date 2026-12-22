/**
 * Compact enrichment index over validated enrichment CSV tables.
 * Performs strict joins on `cityCode` (plus `year` when present), rejects
 * duplicate keys and unknown/invalid city codes without silent overwrite,
 * preserves source rows columnar-style, and stores city lookup as compact
 * CSR typed arrays (no per-city object instance).
 */
import type { CsvTable } from "./csv-parse";
import { DataError } from "./errors";
import { parseStrictInteger } from "./parse-values";
import type { PreparedData } from "./prepared-data";

/** One indexed enrichment table with preserved source rows and compact city lookup. */
export interface EnrichmentTableIndex {
  readonly fileName: string;
  readonly columns: readonly string[];
  /** Join key columns: `[]`, `["cityCode"]`, or `["cityCode", "year"]`. */
  readonly keyColumns: readonly string[];
  /** Preserved source rows (column-cell arrays aligned with `columns`). */
  readonly rows: readonly (readonly string[])[];
  /** Dense city index per row, or `-1` for rows of unkeyed tables. */
  readonly rowCityIndex: Int32Array;
  /** CSR offsets of length `cityCount + 1` into `cityRowIndices` (keyed tables only). */
  readonly cityRowOffsets?: Int32Array;
  /** Row indices grouped by dense city index in source order (keyed tables only). */
  readonly cityRowIndices?: Int32Array;
  /** Strict unique composite key to row index (keyed tables only). */
  readonly rowIndexByKey: ReadonlyMap<string, number>;
}

/** Enrichment tables sorted deterministically by filename. */
export interface EnrichmentIndex {
  readonly cityCount: number;
  readonly tables: readonly EnrichmentTableIndex[];
  readonly tableByName: ReadonlyMap<string, EnrichmentTableIndex>;
}

/** One enrichment row resolved for a city. */
export interface EnrichmentRowRef {
  readonly fileName: string;
  readonly rowIndex: number;
  readonly row: readonly string[];
}

function fail(message: string, source?: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true, source });
}

function unkeyedTable(table: CsvTable): EnrichmentTableIndex {
  const rows = table.rows.map((row) => row.values);
  const rowCityIndex = new Int32Array(rows.length).fill(-1);
  return {
    fileName: table.name,
    columns: [...table.header],
    keyColumns: [],
    rows,
    rowCityIndex,
    rowIndexByKey: new Map(),
  };
}

function indexedTable(
  table: CsvTable,
  prepared: PreparedData,
): EnrichmentTableIndex {
  const columns = [...table.header];
  const codeColumn = columns.indexOf("cityCode");
  const yearColumn = columns.indexOf("year");
  if (codeColumn < 0) return unkeyedTable(table);
  const keyColumns = yearColumn >= 0 ? ["cityCode", "year"] : ["cityCode"];
  const cityCount = prepared.cities.count;
  const rows = table.rows.map((row) => row.values);
  const rowCityIndex = new Int32Array(rows.length);
  const rowIndexByKey = new Map<string, number>();
  const counts = new Int32Array(cityCount);

  table.rows.forEach((row, rowIndex) => {
    const source = `${table.name}:${row.sourceLine}`;
    const rawCode = row.values[codeColumn] ?? "";
    const cityCode = parseStrictInteger(rawCode);
    if (cityCode === undefined) {
      throw fail(`Invalid enrichment cityCode: ${rawCode}`, source);
    }
    const cityIndex = prepared.cities.indexByCode.get(cityCode);
    if (cityIndex === undefined) {
      throw fail(`Unknown cityCode ${cityCode}`, source);
    }
    let key = String(cityCode);
    if (yearColumn >= 0) {
      const rawYear = row.values[yearColumn] ?? "";
      const year = parseStrictInteger(rawYear);
      if (year === undefined) {
        throw fail(`Invalid enrichment year: ${rawYear}`, source);
      }
      key = `${cityCode}|${year}`;
    }
    if (rowIndexByKey.has(key)) {
      throw fail(`Duplicate enrichment key ${key}`, source);
    }
    rowIndexByKey.set(key, rowIndex);
    rowCityIndex[rowIndex] = cityIndex;
    counts[cityIndex] = (counts[cityIndex] as number) + 1;
  });

  const cityRowOffsets = new Int32Array(cityCount + 1);
  for (let city = 0; city < cityCount; city += 1) {
    cityRowOffsets[city + 1] =
      (cityRowOffsets[city] as number) + (counts[city] as number);
  }
  const cursor = cityRowOffsets.slice();
  const cityRowIndices = new Int32Array(rows.length);
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const city = rowCityIndex[rowIndex] as number;
    const position = cursor[city] as number;
    cityRowIndices[position] = rowIndex;
    cursor[city] = position + 1;
  }
  return {
    fileName: table.name,
    columns,
    keyColumns,
    rows,
    rowCityIndex,
    cityRowOffsets,
    cityRowIndices,
    rowIndexByKey,
  };
}

/**
 * Builds the compact enrichment index for already validated enrichment tables.
 * @param prepared - Prepared dataset providing dense city indices.
 * @param tables - Parsed enrichment CSV tables; sorted by filename for determinism.
 * @returns Enrichment index with strict key checks and preserved source rows.
 */
export function buildEnrichmentIndex(
  prepared: PreparedData,
  tables: readonly CsvTable[],
): EnrichmentIndex {
  const sorted = [...tables].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  const indexed = sorted.map((table) => indexedTable(table, prepared));
  return {
    cityCount: prepared.cities.count,
    tables: indexed,
    tableByName: new Map(indexed.map((entry) => [entry.fileName, entry])),
  };
}

/**
 * Resolves all enrichment rows joined to one city code across indexed tables.
 * @param index - Enrichment index built by `buildEnrichmentIndex`.
 * @param prepared - Prepared dataset owning the city lookup.
 * @param cityCode - Source city code to resolve.
 * @returns Ordered row references; empty when the city is unknown or has no rows.
 */
export function enrichmentRowsForCity(
  index: EnrichmentIndex,
  prepared: PreparedData,
  cityCode: number,
): EnrichmentRowRef[] {
  const cityIndex = prepared.cities.indexByCode.get(cityCode);
  if (cityIndex === undefined) return [];
  const result: EnrichmentRowRef[] = [];
  for (const table of index.tables) {
    const offsets = table.cityRowOffsets;
    const rowIndices = table.cityRowIndices;
    if (!offsets || !rowIndices) continue;
    const start = offsets[cityIndex] as number;
    const end = offsets[cityIndex + 1] as number;
    for (let position = start; position < end; position += 1) {
      const rowIndex = rowIndices[position] as number;
      const row = table.rows[rowIndex];
      if (row) result.push({ fileName: table.fileName, rowIndex, row });
    }
  }
  return result;
}
