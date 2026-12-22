/**
 * Strict structural and referential validation for operational datasets.
 * Operates only on parsed `CsvTable` rows; rejects any non-conforming cell
 * with exact file/line/column/value diagnostics and never coerces or drops
 * rows silently. Semantic normalization to `preparedData` follows in L6.
 */
import type { CsvDiagnostic, CsvTable } from "./csv-parse";
import type { ClassifiedDatasetFiles, RequiredCsvKind } from "./dataset-files";
import { parseStrictFinite, parseStrictInt32 } from "./parse-values";

/** Column names required for each mandatory CSV kind. */
export const REQUIRED_COLUMNS: Readonly<
  Record<RequiredCsvKind, readonly string[]>
> = {
  cities: ["cityCode", "cityName", "latitude", "longitude"],
  transportModes: ["name", "code", "terrestrial"],
  transportModeSpeeds: ["year", "transportModeCode", "speedKPH"],
  transportNetwork: [
    "eYearBegin",
    "eYearEnd",
    "cityCodeOri",
    "cityCodeDes",
    "transportModeCode",
  ],
};

/** Outcome of structural + referential validation. */
export interface ValidationReport {
  readonly diagnostics: readonly CsvDiagnostic[];
  readonly ok: boolean;
  /** Valid unique city codes from `cities` (used by downstream joins). */
  readonly cityCodes: ReadonlySet<number>;
  /** Valid unique transport mode codes from `transportModes`. */
  readonly modeCodes: ReadonlySet<number>;
}

function columnIndex(table: CsvTable, name: string): number {
  return table.header.indexOf(name);
}

function pushCell(
  diagnostics: CsvDiagnostic[],
  table: CsvTable,
  line: number,
  column: number,
  value: string,
  message: string,
): void {
  diagnostics.push({ file: table.name, line, column, value, message });
}

function requireColumns(
  table: CsvTable,
  required: readonly string[],
  diagnostics: CsvDiagnostic[],
): boolean {
  let valid = true;
  for (const name of required) {
    if (!table.header.includes(name)) {
      pushCell(
        diagnostics,
        table,
        1,
        table.header.length + 1,
        name,
        `Missing required column: ${name}`,
      );
      valid = false;
    }
  }
  return valid;
}

/** Validates one typed column and returns parsed values aligned with rows. */
function checkColumn<T>(
  table: CsvTable,
  name: string,
  diagnostics: CsvDiagnostic[],
  parse: (value: string) => T | undefined,
  check?: (value: T) => string | undefined,
): (T | undefined)[] {
  const column = columnIndex(table, name);
  return table.rows.map((row) => {
    const raw = row.values[column] ?? "";
    const parsed = parse(raw);
    if (parsed === undefined) {
      pushCell(
        diagnostics,
        table,
        row.sourceLine,
        column + 1,
        raw,
        `Invalid ${name}: ${raw}`,
      );
      return undefined;
    }
    const issue = check?.(parsed);
    if (issue) {
      pushCell(diagnostics, table, row.sourceLine, column + 1, raw, issue);
      return undefined;
    }
    return parsed;
  });
}

function validateCities(
  table: CsvTable,
  diagnostics: CsvDiagnostic[],
): Set<number> {
  const codes = new Set<number>();
  const firstLineByCode = new Map<number, number>();
  const parsedCodes = checkColumn(
    table,
    "cityCode",
    diagnostics,
    parseStrictInt32,
  );
  checkColumn(table, "cityName", diagnostics, (v) =>
    v.length > 0 ? v : undefined,
  );
  checkColumn(table, "latitude", diagnostics, parseStrictFinite, (v) =>
    v >= -90 && v <= 90 ? undefined : `latitude out of range [-90, 90]: ${v}`,
  );
  checkColumn(table, "longitude", diagnostics, parseStrictFinite, (v) =>
    v >= -180 && v <= 180
      ? undefined
      : `longitude out of range [-180, 180]: ${v}`,
  );
  if (table.header.includes("radius")) {
    checkColumn(
      table,
      "radius",
      diagnostics,
      (v) => (v === "" ? 0 : parseStrictFinite(v)),
      (v) => (v >= 0 ? undefined : `Invalid radius: ${v}`),
    );
  }

  parsedCodes.forEach((code, index) => {
    if (code === undefined) return;
    const line = table.rows[index]?.sourceLine ?? 1;
    const previous = firstLineByCode.get(code);
    if (previous !== undefined) {
      pushCell(
        diagnostics,
        table,
        line,
        columnIndex(table, "cityCode") + 1,
        String(code),
        `Duplicate cityCode ${code} (first seen on line ${previous})`,
      );
      return;
    }
    firstLineByCode.set(code, line);
    codes.add(code);
  });
  return codes;
}

function validateModes(
  table: CsvTable,
  diagnostics: CsvDiagnostic[],
): Set<number> {
  const codes = new Set<number>();
  const parsedCodes = checkColumn(table, "code", diagnostics, parseStrictInt32);
  checkColumn(table, "name", diagnostics, (v) =>
    v.length > 0 ? v : undefined,
  );
  checkColumn(table, "terrestrial", diagnostics, (v) =>
    v === "0" || v === "1" ? v : undefined,
  );
  parsedCodes.forEach((code) => {
    if (code !== undefined) codes.add(code);
  });
  return codes;
}

function validateSpeeds(
  table: CsvTable,
  diagnostics: CsvDiagnostic[],
  modeCodes: ReadonlySet<number>,
): void {
  const years = checkColumn(table, "year", diagnostics, parseStrictInt32);
  const modes = checkColumn(
    table,
    "transportModeCode",
    diagnostics,
    parseStrictInt32,
  );
  checkColumn(table, "speedKPH", diagnostics, parseStrictFinite, (v) =>
    v > 0 ? undefined : `speedKPH must be positive: ${v}`,
  );
  modes.forEach((mode, index) => {
    if (mode === undefined || modeCodes.has(mode)) return;
    const row = table.rows[index];
    pushCell(
      diagnostics,
      table,
      row?.sourceLine ?? 1,
      columnIndex(table, "transportModeCode") + 1,
      row?.values[columnIndex(table, "transportModeCode")] ?? "",
      `Unknown transportModeCode ${mode}`,
    );
  });
  const firstLineByKey = new Map<string, number>();
  const yearColumn = columnIndex(table, "year");
  table.rows.forEach((row, index) => {
    const year = years[index];
    const mode = modes[index];
    if (year === undefined || mode === undefined) return;
    const key = `${mode}|${year}`;
    const previous = firstLineByKey.get(key);
    if (previous !== undefined) {
      pushCell(
        diagnostics,
        table,
        row.sourceLine,
        yearColumn + 1,
        row.values[yearColumn] ?? "",
        `Duplicate speed year ${year} for transportModeCode ${mode} (first seen on line ${previous})`,
      );
    } else {
      firstLineByKey.set(key, row.sourceLine);
    }
  });
}

function validateNetwork(
  table: CsvTable,
  diagnostics: CsvDiagnostic[],
  cityCodes: ReadonlySet<number>,
  modeCodes: ReadonlySet<number>,
): void {
  const begins = checkColumn(
    table,
    "eYearBegin",
    diagnostics,
    parseStrictInt32,
  );
  const endColumn = columnIndex(table, "eYearEnd");
  table.rows.forEach((row, index) => {
    const rawEnd = row.values[endColumn] ?? "";
    if (rawEnd === "") return;
    const end = parseStrictInt32(rawEnd);
    const begin = begins[index];
    if (end === undefined) {
      pushCell(
        diagnostics,
        table,
        row.sourceLine,
        endColumn + 1,
        rawEnd,
        `Invalid eYearEnd: ${rawEnd}`,
      );
    } else if (begin !== undefined && end < begin) {
      pushCell(
        diagnostics,
        table,
        row.sourceLine,
        endColumn + 1,
        rawEnd,
        `eYearEnd ${end} precedes eYearBegin ${begin}`,
      );
    }
  });

  for (const name of ["cityCodeOri", "cityCodeDes"] as const) {
    const column = columnIndex(table, name);
    const codes = checkColumn(table, name, diagnostics, parseStrictInt32);
    codes.forEach((code, index) => {
      if (code === undefined || cityCodes.has(code)) return;
      const row = table.rows[index];
      pushCell(
        diagnostics,
        table,
        row?.sourceLine ?? 1,
        column + 1,
        row?.values[column] ?? "",
        `Unknown cityCode ${code} in ${name}`,
      );
    });
  }

  const modeColumn = columnIndex(table, "transportModeCode");
  const modes = checkColumn(
    table,
    "transportModeCode",
    diagnostics,
    parseStrictInt32,
  );
  modes.forEach((mode, index) => {
    if (mode === undefined || modeCodes.has(mode)) return;
    const row = table.rows[index];
    pushCell(
      diagnostics,
      table,
      row?.sourceLine ?? 1,
      modeColumn + 1,
      row?.values[modeColumn] ?? "",
      `Unknown transportModeCode ${mode}`,
    );
  });
}

function validateEnrichment(
  table: CsvTable,
  diagnostics: CsvDiagnostic[],
  cityCodes: ReadonlySet<number>,
): void {
  const codeColumn = columnIndex(table, "cityCode");
  if (codeColumn < 0) return;
  const yearColumn = columnIndex(table, "year");
  const keys = new Map<string, number>();
  table.rows.forEach((row) => {
    const raw = row.values[codeColumn] ?? "";
    const code = parseStrictInt32(raw);
    if (code === undefined) {
      pushCell(
        diagnostics,
        table,
        row.sourceLine,
        codeColumn + 1,
        raw,
        `Invalid enrichment cityCode: ${raw}`,
      );
      return;
    }
    if (!cityCodes.has(code)) {
      pushCell(
        diagnostics,
        table,
        row.sourceLine,
        codeColumn + 1,
        raw,
        `Unknown cityCode ${code}`,
      );
    }
    const yearRaw = yearColumn >= 0 ? (row.values[yearColumn] ?? "") : "";
    const year = yearColumn >= 0 ? parseStrictInt32(yearRaw) : undefined;
    if (yearColumn >= 0 && year === undefined) {
      pushCell(
        diagnostics,
        table,
        row.sourceLine,
        yearColumn + 1,
        yearRaw,
        `Invalid enrichment year: ${yearRaw}`,
      );
    }
    const key = year !== undefined ? `${code}|${year}` : String(code);
    const previous = keys.get(key);
    if (previous !== undefined) {
      pushCell(
        diagnostics,
        table,
        row.sourceLine,
        codeColumn + 1,
        raw,
        `Duplicate enrichment key ${key} (first seen on line ${previous})`,
      );
    } else {
      keys.set(key, row.sourceLine);
    }
  });
}

/**
 * Validates all classified required CSVs and enrichment tables.
 * @param classified - Required/optional dataset file classification.
 * @param tables - Parsed CSV tables (matched to classified files by name).
 * @returns Diagnostics plus valid unique city/mode code sets.
 */
export function validateDataset(
  classified: ClassifiedDatasetFiles,
  tables: readonly CsvTable[],
): ValidationReport {
  const diagnostics: CsvDiagnostic[] = [];
  const tableByName = new Map(tables.map((table) => [table.name, table]));
  const requiredTable = (kind: RequiredCsvKind): CsvTable | undefined => {
    const file = classified.required[kind];
    return file ? tableByName.get(file.name) : undefined;
  };

  const cities = requiredTable("cities");
  const modes = requiredTable("transportModes");
  const speeds = requiredTable("transportModeSpeeds");
  const network = requiredTable("transportNetwork");

  for (const kind of [
    "cities",
    "transportModes",
    "transportModeSpeeds",
    "transportNetwork",
  ] as const) {
    const table = requiredTable(kind);
    if (!table) {
      diagnostics.push({
        file: classified.required[kind]?.name ?? kind,
        line: 1,
        column: 1,
        value: "",
        message: `Missing parsed table for required CSV ${kind}`,
      });
    }
  }

  let cityCodes = new Set<number>();
  let modeCodes = new Set<number>();
  let cityCodesValid = false;
  let modeCodesValid = false;
  if (cities && requireColumns(cities, REQUIRED_COLUMNS.cities, diagnostics)) {
    cityCodes = validateCities(cities, diagnostics);
    cityCodesValid = true;
  }
  if (
    modes &&
    requireColumns(modes, REQUIRED_COLUMNS.transportModes, diagnostics)
  ) {
    modeCodes = validateModes(modes, diagnostics);
    modeCodesValid = true;
  }
  if (
    speeds &&
    requireColumns(speeds, REQUIRED_COLUMNS.transportModeSpeeds, diagnostics)
  ) {
    validateSpeeds(speeds, diagnostics, modeCodes);
  }
  // Cross-table reference checks only run when both source tables validated.
  if (
    network &&
    requireColumns(network, REQUIRED_COLUMNS.transportNetwork, diagnostics) &&
    cityCodesValid &&
    modeCodesValid
  ) {
    validateNetwork(network, diagnostics, cityCodes, modeCodes);
  }

  for (const file of classified.enrichments) {
    const table = tableByName.get(file.name);
    if (table && cityCodesValid)
      validateEnrichment(table, diagnostics, cityCodes);
  }

  return {
    diagnostics,
    ok: diagnostics.length === 0,
    cityCodes: new Set([...cityCodes].sort((a, b) => a - b)),
    modeCodes: new Set([...modeCodes].sort((a, b) => a - b)),
  };
}
