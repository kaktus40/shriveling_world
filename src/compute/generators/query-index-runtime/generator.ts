/**
 * @module src/compute/generators/query-index-runtime/generator
 * CPU runtime index for `query-index-runtime` (`REQ-GEN-023`, `REQ-UI-007`):
 * queries compact SoA city/edge arrays and CSR enrichment tables without
 * creating heavyweight per-city instances.
 */

import {
  type EnrichmentIndex,
  getCityEnrichmentRows,
} from "../../../core/data/enrichment-index.js";

/** Compact input payload transferred to the query worker. */
export interface QueryIndexInput {
  readonly cityCodes: Int32Array;
  readonly cityNames: readonly string[];
  readonly countryCodes: readonly string[];
  readonly edgeCount: number;
  readonly edgeSrcIndexes: Uint32Array;
  readonly edgeDstIndexes: Uint32Array;
  readonly edgeYearBegin: Int32Array;
  readonly edgeYearEnd: Int32Array;
  readonly enrichmentIndex: EnrichmentIndex;
}

/** Search and typed filter criteria. */
export interface CityQueryFilter {
  readonly text?: string;
  readonly countryCode?: string;
  readonly cityCode?: number;
  readonly year: number;
  readonly minActiveEdges?: number;
  readonly limit?: number;
}

/** Compact search result row. */
export interface CityQueryResultItem {
  readonly cityIndex: number;
  readonly cityCode: number;
  readonly cityName: string;
  readonly countryCode: string;
  readonly activeEdgeCount: number;
}

/** Enrichment table slice for a city inspection view. */
export interface CityInspectionEnrichment {
  readonly fileName: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** Detailed inspection view for a selected city and year. */
export interface CityInspectionView {
  readonly cityIndex: number;
  readonly cityCode: number;
  readonly cityName: string;
  readonly countryCode: string;
  readonly year: number;
  readonly activeEdgeCount: number;
  readonly enrichmentTables: readonly CityInspectionEnrichment[];
}

/** Searchable runtime index handle. */
export interface QueryIndexRuntime {
  search(filter: CityQueryFilter): CityQueryResultItem[];
  inspectCity(cityCode: number, year: number): CityInspectionView | null;
}

/**
 * Builds a deterministic, low-footprint `QueryIndexRuntime` over SoA arrays.
 */
export function buildQueryIndexRuntime(
  input: QueryIndexInput,
): QueryIndexRuntime {
  const cityCount = input.cityCodes.length;
  const lowerNames = input.cityNames.map((n) => n.toLowerCase());
  const lowerCountries = input.countryCodes.map((c) => c.toLowerCase());
  const indexByCode = new Map<number, number>();
  for (let i = 0; i < cityCount; i += 1) {
    indexByCode.set(input.cityCodes[i], i);
  }

  function countActiveEdgesForYear(year: number): Uint32Array {
    const counts = new Uint32Array(cityCount);
    for (let e = 0; e < input.edgeCount; e += 1) {
      if (year >= input.edgeYearBegin[e] && year <= input.edgeYearEnd[e]) {
        const s = input.edgeSrcIndexes[e];
        const d = input.edgeDstIndexes[e];
        if (s < cityCount) counts[s] += 1;
        if (d < cityCount) counts[d] += 1;
      }
    }
    return counts;
  }

  return {
    search(filter: CityQueryFilter): CityQueryResultItem[] {
      const q = (filter.text ?? "").trim().toLowerCase();
      const countryFilter = (filter.countryCode ?? "").trim().toLowerCase();
      const minEdges = filter.minActiveEdges ?? 0;
      const limit = filter.limit ?? 100;
      const counts = countActiveEdgesForYear(filter.year);
      const results: CityQueryResultItem[] = [];

      for (let i = 0; i < cityCount; i += 1) {
        if (
          filter.cityCode !== undefined &&
          input.cityCodes[i] !== filter.cityCode
        ) {
          continue;
        }
        if (countryFilter && lowerCountries[i] !== countryFilter) {
          continue;
        }
        if (q && !lowerNames[i].includes(q) && !lowerCountries[i].includes(q)) {
          continue;
        }
        if (counts[i] < minEdges) {
          continue;
        }
        results.push({
          cityIndex: i,
          cityCode: input.cityCodes[i],
          cityName: input.cityNames[i],
          countryCode: input.countryCodes[i],
          activeEdgeCount: counts[i],
        });
        if (results.length >= limit) break;
      }
      return results;
    },

    inspectCity(cityCode: number, year: number): CityInspectionView | null {
      const idx = indexByCode.get(cityCode);
      if (idx === undefined) return null;
      const counts = countActiveEdgesForYear(year);
      const enrichmentTables: CityInspectionEnrichment[] =
        input.enrichmentIndex.tables.map((t, tIdx) => ({
          fileName: t.fileName,
          headers: t.headers,
          rows: getCityEnrichmentRows(input.enrichmentIndex, tIdx, idx),
        }));

      return {
        cityIndex: idx,
        cityCode,
        cityName: input.cityNames[idx],
        countryCode: input.countryCodes[idx],
        year,
        activeEdgeCount: counts[idx],
        enrichmentTables,
      };
    },
  };
}
