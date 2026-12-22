/**
 * Deterministic compact preparedData normalization.
 * Converts validated CSV tables into sorted typed-array city/mode tables,
 * network edges with dense indices and year bounds, and yearly m/s speed
 * series. Raw CSV tables are retained only when debug retention is requested.
 */
import type { CsvTable } from "./csv-parse";
import type { ClassifiedDatasetFiles, RequiredCsvKind } from "./dataset-files";
import { DataError } from "./errors";
import { parseStrictFinite, parseStrictInteger } from "./parse-values";
import {
  createSpeedSeries,
  type SpeedPoint,
  type SpeedSeries,
} from "./speed-equation";
import { REQUIRED_COLUMNS } from "./validation";

/** Normalized cities sorted by `cityCode` ascending with dense indices. */
export interface PreparedCities {
  readonly count: number;
  readonly cityCode: Int32Array;
  /** Latitude in radians from the equator. */
  readonly latitudeRad: Float64Array;
  /** Longitude in radians from Greenwich. */
  readonly longitudeRad: Float64Array;
  /** City radius in meters (`0` when the source cell is empty). */
  readonly radiusMeters: Float64Array;
  readonly names: readonly string[];
  readonly indexByCode: ReadonlyMap<number, number>;
}

/** Normalized modes sorted by code ascending with dense indices. */
export interface PreparedModes {
  readonly count: number;
  readonly code: Int32Array;
  readonly names: readonly string[];
  /** `1` for terrestrial modes, `0` otherwise. */
  readonly terrestrial: Uint8Array;
  readonly indexByCode: ReadonlyMap<number, number>;
}

/** Per-mode yearly speed series indexed by dense mode index (m/s). */
export interface PreparedSpeeds {
  readonly pointsByMode: readonly SpeedSeries[];
}

/** Network edges in source order using dense city/mode indices and year bounds. */
export interface PreparedNetwork {
  readonly count: number;
  readonly cityOriIndex: Int32Array;
  readonly cityDesIndex: Int32Array;
  readonly modeIndex: Int32Array;
  readonly eYearBegin: Int32Array;
  /** Normalized end year (`lastYear` when the source cell is empty). */
  readonly eYearEnd: Int32Array;
}

/** Debug-only raw tables retained when explicit debug retention is enabled. */
export interface PreparedDebug {
  readonly rawCsvTables: readonly CsvTable[];
}

/** Compact deterministic hand-off consumed by all later generators. */
export interface PreparedData {
  /** Global maximum year across speed samples and network boundaries. */
  readonly lastYear: number;
  readonly cities: PreparedCities;
  readonly modes: PreparedModes;
  readonly speeds: PreparedSpeeds;
  readonly network: PreparedNetwork;
  readonly debug?: PreparedDebug;
}

/** Preparation options; raw CSV retention is disabled unless requested. */
export interface PrepareOptions {
  readonly retainRawCsv?: boolean;
}

function fail(message: string, source?: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true, source });
}

function requiredTable(
  classified: ClassifiedDatasetFiles,
  tables: readonly CsvTable[],
  kind: RequiredCsvKind,
): CsvTable {
  const file = classified.required[kind];
  const table = file
    ? tables.find((candidate) => candidate.name === file.name)
    : undefined;
  if (!table) {
    throw fail(`Missing parsed table for required CSV ${kind}`, file?.name);
  }
  for (const column of REQUIRED_COLUMNS[kind]) {
    if (!table.header.includes(column)) {
      throw fail(
        `Missing required column ${column} in ${table.name}`,
        table.name,
      );
    }
  }
  return table;
}

function readInt(
  value: string,
  table: CsvTable,
  line: number,
  field: string,
): number {
  const parsed = parseStrictInteger(value);
  if (parsed === undefined) {
    throw fail(`Invalid ${field}: ${value}`, `${table.name}:${line}`);
  }
  if (parsed < -2147483648 || parsed > 2147483647) {
    throw fail(
      `${field} out of int32 range: ${parsed}`,
      `${table.name}:${line}`,
    );
  }
  return parsed;
}

function readFinite(
  value: string,
  table: CsvTable,
  line: number,
  field: string,
): number {
  const parsed = parseStrictFinite(value);
  if (parsed === undefined) {
    throw fail(`Invalid ${field}: ${value}`, `${table.name}:${line}`);
  }
  return parsed;
}

interface CityRecord {
  readonly code: number;
  readonly name: string;
  readonly latDeg: number;
  readonly lonDeg: number;
  readonly radius: number;
  readonly line: number;
}

function parseCities(table: CsvTable): PreparedCities {
  const records: CityRecord[] = table.rows.map((row) => {
    const name = row.record.cityName ?? "";
    if (name.length === 0) {
      throw fail("Empty cityName", `${table.name}:${row.sourceLine}`);
    }
    const rawRadius = row.record.radius ?? "";
    const radius =
      rawRadius === ""
        ? 0
        : readFinite(rawRadius, table, row.sourceLine, "radius");
    if (radius < 0) {
      throw fail(
        `Negative radius: ${radius}`,
        `${table.name}:${row.sourceLine}`,
      );
    }
    return {
      code: readInt(
        row.record.cityCode ?? "",
        table,
        row.sourceLine,
        "cityCode",
      ),
      name,
      latDeg: readFinite(
        row.record.latitude ?? "",
        table,
        row.sourceLine,
        "latitude",
      ),
      lonDeg: readFinite(
        row.record.longitude ?? "",
        table,
        row.sourceLine,
        "longitude",
      ),
      radius,
      line: row.sourceLine,
    };
  });
  records.sort((a, b) => a.code - b.code || a.line - b.line);

  const cityCode = new Int32Array(records.length);
  const latitudeRad = new Float64Array(records.length);
  const longitudeRad = new Float64Array(records.length);
  const radiusMeters = new Float64Array(records.length);
  const names: string[] = [];
  const indexByCode = new Map<number, number>();
  const DEG_TO_RAD = Math.PI / 180;
  records.forEach((record, index) => {
    if (index > 0 && record.code === records[index - 1]?.code) {
      throw fail(
        `Duplicate cityCode ${record.code} (first seen on line ${records[index - 1]?.line})`,
        `${table.name}:${record.line}`,
      );
    }
    cityCode[index] = record.code;
    latitudeRad[index] = record.latDeg * DEG_TO_RAD;
    longitudeRad[index] = record.lonDeg * DEG_TO_RAD;
    radiusMeters[index] = record.radius;
    names.push(record.name);
    indexByCode.set(record.code, index);
  });
  return {
    count: records.length,
    cityCode,
    latitudeRad,
    longitudeRad,
    radiusMeters,
    names,
    indexByCode,
  };
}

function parseModes(table: CsvTable): PreparedModes {
  const records = table.rows
    .map((row) => {
      const name = row.record.name ?? "";
      if (name.length === 0) {
        throw fail("Empty mode name", `${table.name}:${row.sourceLine}`);
      }
      const terrestrialRaw = row.record.terrestrial ?? "";
      if (terrestrialRaw !== "0" && terrestrialRaw !== "1") {
        throw fail(
          `Invalid terrestrial flag: ${terrestrialRaw}`,
          `${table.name}:${row.sourceLine}`,
        );
      }
      return {
        code: readInt(row.record.code ?? "", table, row.sourceLine, "code"),
        name,
        terrestrial: terrestrialRaw === "1" ? 1 : 0,
        line: row.sourceLine,
      };
    })
    .sort((a, b) => a.code - b.code || a.line - b.line);

  const code = new Int32Array(records.length);
  const names: string[] = [];
  const terrestrial = new Uint8Array(records.length);
  const indexByCode = new Map<number, number>();
  records.forEach((record, index) => {
    if (index > 0 && record.code === records[index - 1]?.code) {
      throw fail(
        `Duplicate transport mode code ${record.code}`,
        `${table.name}:${record.line}`,
      );
    }
    code[index] = record.code;
    names.push(record.name);
    terrestrial[index] = record.terrestrial;
    indexByCode.set(record.code, index);
  });
  return { count: records.length, code, names, terrestrial, indexByCode };
}

interface SpeedRecord {
  readonly year: number;
  readonly modeIndex: number;
  readonly speedKph: number;
  readonly line: number;
}

function parseSpeedRecords(
  table: CsvTable,
  modes: PreparedModes,
): SpeedRecord[] {
  return table.rows.map((row) => {
    const year = readInt(row.record.year ?? "", table, row.sourceLine, "year");
    const modeCode = readInt(
      row.record.transportModeCode ?? "",
      table,
      row.sourceLine,
      "transportModeCode",
    );
    const modeIndex = modes.indexByCode.get(modeCode);
    if (modeIndex === undefined) {
      throw fail(
        `Unknown transportModeCode ${modeCode}`,
        `${table.name}:${row.sourceLine}`,
      );
    }
    const speedKph = readFinite(
      row.record.speedKPH ?? "",
      table,
      row.sourceLine,
      "speedKPH",
    );
    if (speedKph <= 0) {
      throw fail(
        `speedKPH must be positive: ${speedKph}`,
        `${table.name}:${row.sourceLine}`,
      );
    }
    return { year, modeIndex, speedKph, line: row.sourceLine };
  });
}

function buildSpeeds(
  records: readonly SpeedRecord[],
  modeCount: number,
): PreparedSpeeds {
  const pointsByMode: SpeedPoint[][] = Array.from(
    { length: modeCount },
    () => [],
  );
  for (const record of records) {
    pointsByMode[record.modeIndex]?.push({
      year: record.year,
      speedMps: record.speedKph / 3.6,
    });
  }
  const series = pointsByMode.map((points) => {
    try {
      return createSpeedSeries(points);
    } catch (error) {
      if (error instanceof DataError) throw error;
      throw fail("Invalid speed series");
    }
  });
  return { pointsByMode: series };
}

interface EdgeRecord {
  readonly begin: number;
  readonly end: number | undefined;
  readonly oriIndex: number;
  readonly desIndex: number;
  readonly modeIndex: number;
  readonly line: number;
}

function parseEdges(
  table: CsvTable,
  cities: PreparedCities,
  modes: PreparedModes,
): EdgeRecord[] {
  return table.rows.map((row) => {
    const begin = readInt(
      row.record.eYearBegin ?? "",
      table,
      row.sourceLine,
      "eYearBegin",
    );
    const rawEnd = row.record.eYearEnd ?? "";
    const end =
      rawEnd === ""
        ? undefined
        : readInt(rawEnd, table, row.sourceLine, "eYearEnd");
    if (end !== undefined && end < begin) {
      throw fail(
        `eYearEnd ${end} precedes eYearBegin ${begin}`,
        `${table.name}:${row.sourceLine}`,
      );
    }
    const oriCode = readInt(
      row.record.cityCodeOri ?? "",
      table,
      row.sourceLine,
      "cityCodeOri",
    );
    const desCode = readInt(
      row.record.cityCodeDes ?? "",
      table,
      row.sourceLine,
      "cityCodeDes",
    );
    const oriIndex = cities.indexByCode.get(oriCode);
    if (oriIndex === undefined) {
      throw fail(
        `Unknown cityCode ${oriCode} in cityCodeOri`,
        `${table.name}:${row.sourceLine}`,
      );
    }
    const desIndex = cities.indexByCode.get(desCode);
    if (desIndex === undefined) {
      throw fail(
        `Unknown cityCode ${desCode} in cityCodeDes`,
        `${table.name}:${row.sourceLine}`,
      );
    }
    const modeCode = readInt(
      row.record.transportModeCode ?? "",
      table,
      row.sourceLine,
      "transportModeCode",
    );
    const modeIndex = modes.indexByCode.get(modeCode);
    if (modeIndex === undefined) {
      throw fail(
        `Unknown transportModeCode ${modeCode}`,
        `${table.name}:${row.sourceLine}`,
      );
    }
    return { begin, end, oriIndex, desIndex, modeIndex, line: row.sourceLine };
  });
}

function computeLastYear(
  speedRecords: readonly SpeedRecord[],
  edges: readonly EdgeRecord[],
): number {
  let lastYear: number | undefined;
  const consider = (year: number) => {
    if (lastYear === undefined || year > lastYear) lastYear = year;
  };
  for (const record of speedRecords) consider(record.year);
  for (const edge of edges) {
    consider(edge.begin);
    if (edge.end !== undefined) consider(edge.end);
  }
  if (lastYear === undefined) {
    throw fail("Dataset has no year information in speeds or network");
  }
  return lastYear;
}

function buildNetwork(
  edges: readonly EdgeRecord[],
  lastYear: number,
): PreparedNetwork {
  const cityOriIndex = new Int32Array(edges.length);
  const cityDesIndex = new Int32Array(edges.length);
  const modeIndex = new Int32Array(edges.length);
  const eYearBegin = new Int32Array(edges.length);
  const eYearEnd = new Int32Array(edges.length);
  edges.forEach((edge, index) => {
    cityOriIndex[index] = edge.oriIndex;
    cityDesIndex[index] = edge.desIndex;
    modeIndex[index] = edge.modeIndex;
    eYearBegin[index] = edge.begin;
    eYearEnd[index] = edge.end ?? lastYear;
  });
  return {
    count: edges.length,
    cityOriIndex,
    cityDesIndex,
    modeIndex,
    eYearBegin,
    eYearEnd,
  };
}

/**
 * Normalizes one validated dataset bundle into compact preparedData.
 * @param classified - File classification identifying the four required CSVs.
 * @param tables - Parsed CSV tables (must contain the classified required tables).
 * @param options - Optional explicit debug retention of raw CSV tables.
 * @returns Deterministic prepared data with dense indices, radians/m/s units, and normalized year bounds.
 */
export function prepareDataset(
  classified: ClassifiedDatasetFiles,
  tables: readonly CsvTable[],
  options: PrepareOptions = {},
): PreparedData {
  const cities = parseCities(requiredTable(classified, tables, "cities"));
  const modes = parseModes(requiredTable(classified, tables, "transportModes"));
  const speedRecords = parseSpeedRecords(
    requiredTable(classified, tables, "transportModeSpeeds"),
    modes,
  );
  const speeds = buildSpeeds(speedRecords, modes.count);
  const edges = parseEdges(
    requiredTable(classified, tables, "transportNetwork"),
    cities,
    modes,
  );
  const lastYear = computeLastYear(speedRecords, edges);
  const network = buildNetwork(edges, lastYear);
  const prepared: PreparedData = {
    lastYear,
    cities,
    modes,
    speeds,
    network,
  };
  if (!options.retainRawCsv) return prepared;
  return { ...prepared, debug: { rawCsvTables: [...tables] } };
}

/**
 * Test/diagnostic hook estimating raw CSV text size retained in prepared data.
 * @param prepared - Preparation result to inspect.
 * @returns Estimated UTF-16 bytes of retained raw CSV tables; `0` when released.
 */
export function retainedRawCsvBytes(prepared: PreparedData): number {
  if (!prepared.debug) return 0;
  let codeUnits = 0;
  for (const table of prepared.debug.rawCsvTables) {
    codeUnits += table.name.length;
    for (const row of table.rows) {
      for (const value of row.values) codeUnits += value.length;
    }
  }
  return codeUnits * 2;
}
