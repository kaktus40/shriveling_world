/**
 * @module src/core/data/validation
 * Strict structural and referential dataset validation (`REQ-DATA-003`, `REQ-DATA-005`).
 * Rejects non-int32 identifiers, invalid coordinates, missing/non-terrestrial `road`,
 * duplicate speed years, and unresolved city/mode references without silent coercion.
 */

import type { CoreError, CsvDiagnostic } from "../../contracts/index.js";
import type { ClassifiedDatasetCsvs, ParsedCsvTable } from "./csv-parser.js";

/** Validated city record before normalization. */
export interface ValidatedCityRow {
  readonly cityCode: number;
  readonly cityName: string;
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  readonly radius?: number;
}

/** Validated transport mode record. */
export interface ValidatedModeRow {
  readonly code: number;
  readonly name: string;
  readonly terrestrial: boolean;
}

/** Validated yearly mode speed sample. */
export interface ValidatedSpeedRow {
  readonly year: number;
  readonly transportModeCode: number;
  readonly speedKph: number;
}

/** Validated transport network edge (`eYearEnd === null` means open). */
export interface ValidatedEdgeRow {
  readonly eYearBegin: number;
  readonly eYearEnd: number | null;
  readonly cityCodeOri: number;
  readonly cityCodeDes: number;
  readonly transportModeCode: number;
}

/** Validated optional enrichment table preserving source rows. */
export interface ValidatedEnrichmentTable {
  readonly fileName: string;
  readonly headers: readonly string[];
  readonly hasYearColumn: boolean;
  readonly rows: readonly {
    readonly cityCode: number;
    readonly year?: number;
    readonly cells: readonly string[];
  }[];
}

/** Complete validated dataset ready for `L6-PREPARED` normalization. */
export interface ValidatedDataset {
  readonly cities: readonly ValidatedCityRow[];
  readonly modes: readonly ValidatedModeRow[];
  readonly roadModeCode: number;
  readonly speeds: readonly ValidatedSpeedRow[];
  readonly edges: readonly ValidatedEdgeRow[];
  readonly enrichments: readonly ValidatedEnrichmentTable[];
  readonly warnings?: readonly CsvDiagnostic[];
}

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;

function parseStrictInt32(raw: string): number | null {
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

function parseStrictFinite(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function colIndexMap(table: ParsedCsvTable): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < table.normalizedHeaders.length; i += 1) {
    map.set(table.normalizedHeaders[i], i);
  }
  return map;
}

function pushError(
  diagnostics: CsvDiagnostic[],
  file: string,
  line: number,
  column: string,
  value: string,
  message: string,
): void {
  diagnostics.push({ level: "error", message, file, line, column, value });
}

function pushWarning(
  warnings: CsvDiagnostic[],
  file: string,
  line: number,
  column: string,
  value: string,
  message: string,
): void {
  warnings.push({ level: "warning", message, file, line, column, value });
}

function validateCitiesTable(
  table: ParsedCsvTable,
  diagnostics: CsvDiagnostic[],
): { cities: ValidatedCityRow[]; knownCityCodes: Set<number> } {
  const cols = colIndexMap(table);
  const cCodeIdx = cols.get("citycode") as number;
  const cNameIdx = cols.get("cityname") as number;
  const cLatIdx = cols.get("latitude") as number;
  const cLonIdx = cols.get("longitude") as number;
  const cRadIdx = cols.get("radius");

  const cities: ValidatedCityRow[] = [];
  const knownCityCodes = new Set<number>();

  for (let i = 0; i < table.rows.length; i += 1) {
    const row = table.rows[i];
    const line = i + 2;
    const file = table.fileName;

    const cityCode = parseStrictInt32(row[cCodeIdx]);
    if (cityCode === null) {
      pushError(
        diagnostics,
        file,
        line,
        "cityCode",
        row[cCodeIdx],
        "Invalid int32 cityCode",
      );
      continue;
    }
    if (knownCityCodes.has(cityCode)) {
      pushError(
        diagnostics,
        file,
        line,
        "cityCode",
        row[cCodeIdx],
        `Duplicate cityCode ${cityCode}`,
      );
      continue;
    }
    const cityName = row[cNameIdx].trim();
    if (cityName.length === 0) {
      pushError(
        diagnostics,
        file,
        line,
        "cityName",
        row[cNameIdx],
        "Empty cityName",
      );
      continue;
    }
    const latitudeDeg = parseStrictFinite(row[cLatIdx]);
    if (latitudeDeg === null || latitudeDeg < -90 || latitudeDeg > 90) {
      pushError(
        diagnostics,
        file,
        line,
        "latitude",
        row[cLatIdx],
        "Invalid latitude [-90, 90]",
      );
      continue;
    }
    const longitudeDeg = parseStrictFinite(row[cLonIdx]);
    if (longitudeDeg === null || longitudeDeg < -180 || longitudeDeg > 180) {
      pushError(
        diagnostics,
        file,
        line,
        "longitude",
        row[cLonIdx],
        "Invalid longitude [-180, 180]",
      );
      continue;
    }

    let radius: number | undefined;
    if (cRadIdx !== undefined) {
      const rawRad = row[cRadIdx].trim();
      const lowerRad = rawRad.toLowerCase();
      if (
        rawRad.length > 0 &&
        lowerRad !== "na" &&
        lowerRad !== "null" &&
        lowerRad !== "nan"
      ) {
        const parsedRad = parseStrictFinite(rawRad);
        if (parsedRad === null || parsedRad < 0) {
          pushError(
            diagnostics,
            file,
            line,
            "radius",
            row[cRadIdx],
            "Invalid non-negative radius",
          );
          continue;
        }
        radius = parsedRad;
      }
    }

    knownCityCodes.add(cityCode);
    cities.push({ cityCode, cityName, latitudeDeg, longitudeDeg, radius });
  }

  return { cities, knownCityCodes };
}

function validateModesTable(
  table: ParsedCsvTable,
  diagnostics: CsvDiagnostic[],
): {
  modes: ValidatedModeRow[];
  knownModeCodes: Set<number>;
  roadModeCode: number | null;
} {
  const cols = colIndexMap(table);
  const mNameIdx = cols.get("name") as number;
  const mCodeIdx = cols.get("code") as number;
  const mTerrIdx = cols.get("terrestrial") as number;

  const modes: ValidatedModeRow[] = [];
  const knownModeCodes = new Set<number>();
  let roadModeCode: number | null = null;
  let roadCount = 0;

  for (let i = 0; i < table.rows.length; i += 1) {
    const row = table.rows[i];
    const line = i + 2;
    const file = table.fileName;

    const name = row[mNameIdx].trim();
    if (name.length === 0) {
      pushError(
        diagnostics,
        file,
        line,
        "name",
        row[mNameIdx],
        "Empty mode name",
      );
      continue;
    }
    const code = parseStrictInt32(row[mCodeIdx]);
    if (code === null || knownModeCodes.has(code)) {
      pushError(
        diagnostics,
        file,
        line,
        "code",
        row[mCodeIdx],
        "Invalid or duplicate mode code",
      );
      continue;
    }
    const terr = parseStrictInt32(row[mTerrIdx]);
    if (terr !== 0 && terr !== 1) {
      pushError(
        diagnostics,
        file,
        line,
        "terrestrial",
        row[mTerrIdx],
        "terrestrial must be 0 or 1",
      );
      continue;
    }
    if (name.toLowerCase() === "road") {
      roadCount += 1;
      if (terr !== 1) {
        pushError(
          diagnostics,
          file,
          line,
          "terrestrial",
          row[mTerrIdx],
          'Mode "road" must have terrestrial = 1',
        );
        continue;
      }
      roadModeCode = code;
    }

    knownModeCodes.add(code);
    modes.push({ code, name, terrestrial: terr === 1 });
  }

  if (roadCount !== 1 || roadModeCode === null) {
    pushError(
      diagnostics,
      table.fileName,
      1,
      "name",
      "road",
      `Expected exactly one "road" transport mode (found ${roadCount})`,
    );
  }

  return { modes, knownModeCodes, roadModeCode };
}

function validateSpeedsTable(
  table: ParsedCsvTable,
  knownModeCodes: ReadonlySet<number>,
  diagnostics: CsvDiagnostic[],
  lenient = false,
  warnings: CsvDiagnostic[] = [],
): ValidatedSpeedRow[] {
  const cols = colIndexMap(table);
  const sYearIdx = cols.get("year") as number;
  const sModeIdx = cols.get("transportmodecode") as number;
  const sKphIdx = cols.get("speedkph") as number;

  const speeds: ValidatedSpeedRow[] = [];
  const seenModeYears = new Set<string>();

  for (let i = 0; i < table.rows.length; i += 1) {
    const row = table.rows[i];
    const line = i + 2;
    const file = table.fileName;

    const year = parseStrictInt32(row[sYearIdx]);
    if (year === null) {
      pushError(
        diagnostics,
        file,
        line,
        "year",
        row[sYearIdx],
        "Invalid int32 year",
      );
      continue;
    }
    const modeCode = parseStrictInt32(row[sModeIdx]);
    if (modeCode === null || !knownModeCodes.has(modeCode)) {
      pushError(
        diagnostics,
        file,
        line,
        "transportModeCode",
        row[sModeIdx],
        "Unknown transportModeCode",
      );
      continue;
    }
    const rawKph = lenient ? row[sKphIdx].split(";")[0] : row[sKphIdx];
    if (lenient && row[sKphIdx].includes(";")) {
      pushWarning(
        warnings,
        file,
        line,
        "speedKPH",
        row[sKphIdx],
        "Stripped inline comment/note from speedKPH",
      );
    }
    const speedKph = parseStrictFinite(rawKph);
    if (speedKph === null || speedKph <= 0) {
      pushError(
        diagnostics,
        file,
        line,
        "speedKPH",
        row[sKphIdx],
        "speedKPH must be > 0",
      );
      continue;
    }

    const key = `${modeCode}:${year}`;
    if (seenModeYears.has(key)) {
      pushError(
        diagnostics,
        file,
        line,
        "year",
        row[sYearIdx],
        `Duplicate speed entry for mode ${modeCode} and year ${year}`,
      );
      continue;
    }
    seenModeYears.add(key);
    speeds.push({ year, transportModeCode: modeCode, speedKph });
  }

  return speeds;
}

function validateNetworkTable(
  table: ParsedCsvTable,
  knownCityCodes: ReadonlySet<number>,
  knownModeCodes: ReadonlySet<number>,
  diagnostics: CsvDiagnostic[],
  lenient = false,
  defaultFirstYear = 1900,
  warnings: CsvDiagnostic[] = [],
): ValidatedEdgeRow[] {
  const cols = colIndexMap(table);
  const nBeginIdx = cols.get("eyearbegin") as number;
  const nEndIdx = cols.get("eyearend") as number;
  const nOriIdx = cols.get("citycodeori") as number;
  const nDesIdx = cols.get("citycodedes") as number;
  const nModeIdx = cols.get("transportmodecode") as number;

  const edges: ValidatedEdgeRow[] = [];
  for (let i = 0; i < table.rows.length; i += 1) {
    const row = table.rows[i];
    const line = i + 2;
    const file = table.fileName;

    let eYearBegin: number | null = null;
    if (row[nBeginIdx].trim().length === 0 && lenient) {
      eYearBegin = defaultFirstYear;
      pushWarning(
        warnings,
        file,
        line,
        "eYearBegin",
        row[nBeginIdx],
        `Empty eYearBegin defaulted to ${defaultFirstYear}`,
      );
    } else {
      eYearBegin = parseStrictInt32(row[nBeginIdx]);
    }
    if (eYearBegin === null) {
      pushError(
        diagnostics,
        file,
        line,
        "eYearBegin",
        row[nBeginIdx],
        "Invalid int32 eYearBegin",
      );
      continue;
    }
    let eYearEnd: number | null = null;
    if (row[nEndIdx].trim().length > 0) {
      eYearEnd = parseStrictInt32(row[nEndIdx]);
      if (eYearEnd === null || eYearEnd < eYearBegin) {
        pushError(
          diagnostics,
          file,
          line,
          "eYearEnd",
          row[nEndIdx],
          "Invalid eYearEnd (< eYearBegin)",
        );
        continue;
      }
    }
    const cityCodeOri = parseStrictInt32(row[nOriIdx]);
    if (cityCodeOri === null || !knownCityCodes.has(cityCodeOri)) {
      if (!lenient) {
        pushError(
          diagnostics,
          file,
          line,
          "cityCodeOri",
          row[nOriIdx],
          "Unknown cityCodeOri",
        );
      } else {
        pushWarning(
          warnings,
          file,
          line,
          "cityCodeOri",
          row[nOriIdx],
          "Row skipped (annulled): unknown cityCodeOri",
        );
      }
      continue;
    }
    const cityCodeDes = parseStrictInt32(row[nDesIdx]);
    if (cityCodeDes === null || !knownCityCodes.has(cityCodeDes)) {
      if (!lenient) {
        pushError(
          diagnostics,
          file,
          line,
          "cityCodeDes",
          row[nDesIdx],
          "Unknown cityCodeDes",
        );
      } else {
        pushWarning(
          warnings,
          file,
          line,
          "cityCodeDes",
          row[nDesIdx],
          "Row skipped (annulled): unknown cityCodeDes",
        );
      }
      continue;
    }
    const transportModeCode = parseStrictInt32(row[nModeIdx]);
    if (transportModeCode === null || !knownModeCodes.has(transportModeCode)) {
      pushError(
        diagnostics,
        file,
        line,
        "transportModeCode",
        row[nModeIdx],
        "Unknown transportModeCode",
      );
      continue;
    }

    edges.push({
      eYearBegin,
      eYearEnd,
      cityCodeOri,
      cityCodeDes,
      transportModeCode,
    });
  }

  return edges;
}

function validateEnrichmentTables(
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
        if (!lenient) {
          pushError(
            diagnostics,
            table.fileName,
            line,
            "cityCode",
            row[eCityIdx],
            "Unknown enrichment cityCode",
          );
        } else {
          pushWarning(
            warnings,
            table.fileName,
            line,
            "cityCode",
            row[eCityIdx],
            "Row skipped (annulled): unknown enrichment cityCode",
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
            row[eYearIdx],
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
          row[eCityIdx],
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

/**
 * Validates all classified dataset CSV tables strictly without silent coercion.
 *
 * @param classified - Classified CSV tables from `classifyDatasetCsvs`.
 * @returns Validated dataset records ready for normalization.
 */
export function validateDataset(
  classified: ClassifiedDatasetCsvs,
  options?: { readonly lenient?: boolean },
): ValidatedDataset {
  const lenient = options?.lenient ?? false;
  const diagnostics: CsvDiagnostic[] = [];
  const warnings: CsvDiagnostic[] = [];
  const { cities, knownCityCodes } = validateCitiesTable(
    classified.cities,
    diagnostics,
  );
  const { modes, knownModeCodes, roadModeCode } = validateModesTable(
    classified.transportModes,
    diagnostics,
  );
  const speeds = validateSpeedsTable(
    classified.transportModeSpeeds,
    knownModeCodes,
    diagnostics,
    lenient,
    warnings,
  );
  const minSpeedYear =
    speeds.length > 0
      ? speeds.reduce((min, s) => Math.min(min, s.year), speeds[0].year)
      : 1900;
  const edges = validateNetworkTable(
    classified.transportNetwork,
    knownCityCodes,
    knownModeCodes,
    diagnostics,
    lenient,
    minSpeedYear,
    warnings,
  );
  const enrichments = validateEnrichmentTables(
    classified.enrichments,
    knownCityCodes,
    diagnostics,
    lenient,
    warnings,
  );

  if (diagnostics.length > 0) {
    const error: CoreError = {
      code: "DATASET_INVALID",
      message: `Dataset validation failed with ${diagnostics.length} diagnostic(s)`,
      fatal: true,
      phase: "validate",
      source: diagnostics[0].file,
      diagnostics,
    };
    throw error;
  }

  return {
    cities,
    modes,
    roadModeCode: roadModeCode as number,
    speeds,
    edges,
    enrichments,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
