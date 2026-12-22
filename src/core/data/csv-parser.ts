/**
 * @module src/core/data/csv-parser
 * Canonical CSV parsing, dialect detection, structural inspection, and dataset
 * file classification using Papa Parse with exact file/line/column diagnostics.
 */

import Papa from "papaparse";
import type {
  CoreError,
  CsvDiagnostic,
  CsvSourceInput,
} from "../../contracts/index.js";

/** Explicit dialect override when auto-detection is ambiguous (`REQ-DATA-004`). */
export interface CsvDialectOverride {
  readonly delimiter?: "," | ";" | "\t" | "|";
  readonly quoteChar?: string;
}

/** Parsed CSV table preserving normalized and original headers plus raw string rows. */
export interface ParsedCsvTable {
  readonly fileName: string;
  readonly delimiter: string;
  readonly headers: readonly string[];
  readonly normalizedHeaders: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** Classified dataset CSV tables ready for structural validation (`L5-VALIDATION`). */
export interface ClassifiedDatasetCsvs {
  readonly cities: ParsedCsvTable;
  readonly transportModes: ParsedCsvTable;
  readonly transportModeSpeeds: ParsedCsvTable;
  readonly transportNetwork: ParsedCsvTable;
  readonly enrichments: readonly ParsedCsvTable[];
}

const CANDIDATE_DELIMITERS = [",", ";", "\t", "|"] as const;

const REQUIRED_HEADERS = {
  cities: ["citycode", "cityname", "latitude", "longitude"],
  transportModes: ["name", "code", "terrestrial"],
  transportModeSpeeds: ["year", "transportmodecode", "speedkph"],
  transportNetwork: [
    "eyearbegin",
    "eyearend",
    "citycodeori",
    "citycodedes",
    "transportmodecode",
  ],
} as const;

function decodeSource(content: string | ArrayBuffer): string {
  const raw =
    typeof content === "string"
      ? content
      : new TextDecoder("utf-8").decode(content);
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
}

function makeDatasetError(
  code: "DATASET_INVALID" | "DATASET_AMBIGUOUS_DIALECT",
  message: string,
  source: string,
  diagnostics: readonly CsvDiagnostic[],
): CoreError {
  return {
    code,
    message,
    fatal: true,
    phase: "parse",
    source,
    diagnostics,
  };
}

function extractSampleLines(text: string, maxLines: number): string[] {
  const lines: string[] = [];
  let start = 0;
  while (start < text.length && lines.length < maxLines) {
    const nl = text.indexOf("\n", start);
    const end = nl === -1 ? text.length : nl;
    const rawLine =
      end > start && text.charCodeAt(end - 1) === 13
        ? text.slice(start, end - 1)
        : text.slice(start, end);
    if (rawLine.trim().length > 0) {
      lines.push(rawLine);
    }
    start = nl === -1 ? text.length : nl + 1;
  }
  return lines;
}

function detectDelimiter(
  text: string,
  fileName: string,
  override?: CsvDialectOverride,
): string {
  if (override?.delimiter) {
    return override.delimiter;
  }

  const sampleLines = extractSampleLines(text, 10);

  if (sampleLines.length === 0) {
    return ",";
  }

  const sampleText = sampleLines.join("\n");
  const consistentDelimiters: string[] = [];

  for (const delim of CANDIDATE_DELIMITERS) {
    const probe = Papa.parse<string[]>(sampleText, {
      delimiter: delim,
      quoteChar: override?.quoteChar ?? '"',
      skipEmptyLines: "greedy",
    });
    if (probe.errors.length > 0 || probe.data.length === 0) {
      continue;
    }
    const firstLen = probe.data[0].length;
    if (firstLen >= 2 && probe.data.every((row) => row.length === firstLen)) {
      consistentDelimiters.push(delim);
    }
  }

  if (consistentDelimiters.length > 1) {
    throw makeDatasetError(
      "DATASET_AMBIGUOUS_DIALECT",
      `Ambiguous CSV dialect in "${fileName}" (candidates: ${consistentDelimiters.join(", ")})`,
      fileName,
      [
        {
          level: "error",
          message: `Multiple valid delimiters detected: ${consistentDelimiters.join(", ")}`,
          file: fileName,
          line: 1,
        },
      ],
    );
  }

  return consistentDelimiters[0] ?? ",";
}

/**
 * Parses a single CSV file with dialect detection and strict row-width checks.
 *
 * @param source - Named CSV input (`string` or `ArrayBuffer`).
 * @param override - Optional explicit dialect override.
 * @returns Parsed table with headers and string rows.
 */
export function parseCsvText(
  source: CsvSourceInput,
  override?: CsvDialectOverride,
): ParsedCsvTable {
  const text = decodeSource(source.content);
  if (text.trim().length === 0) {
    throw makeDatasetError(
      "DATASET_INVALID",
      `Empty CSV file "${source.name}"`,
      source.name,
      [
        {
          level: "error",
          message: "CSV file is empty",
          file: source.name,
          line: 1,
        },
      ],
    );
  }

  const delimiter = detectDelimiter(text, source.name, override);
  const parsed = Papa.parse<string[]>(text, {
    delimiter,
    quoteChar: override?.quoteChar ?? '"',
    skipEmptyLines: "greedy",
  });

  const diagnostics: CsvDiagnostic[] = [];
  for (const err of parsed.errors) {
    diagnostics.push({
      level: "error",
      message: err.message,
      file: source.name,
      line: typeof err.row === "number" ? err.row + 1 : undefined,
    });
  }

  if (parsed.data.length === 0) {
    diagnostics.push({
      level: "error",
      message: "CSV header row is missing",
      file: source.name,
      line: 1,
    });
  }

  const headers = (parsed.data[0] ?? []).map((cell) => cell.trim());
  const normalizedHeaders = headers.map((h) => h.toLowerCase());
  const rows = parsed.data.slice(1);
  const lastHeader = normalizedHeaders[normalizedHeaders.length - 1] ?? "";
  const hasOptionalTrailingNote =
    lastHeader === "notes" ||
    lastHeader === "note" ||
    lastHeader === "comment" ||
    lastHeader === "comments";

  for (let i = 0; i < rows.length; i += 1) {
    let row = rows[i];
    // Handle mixed semicolon-delimited note lines inside comma CSVs (e.g. World_1M)
    if (row.length === 1 && headers.length > 1 && row[0].includes(";")) {
      row = row[0].split(";").slice(0, headers.length);
      rows[i] = row;
    }
    // Pad missing trailing optional notes column (e.g. Europe_1M, Germany_22)
    if (hasOptionalTrailingNote && row.length === headers.length - 1) {
      row = [...row, ""];
      rows[i] = row;
    }
    // Trim extra trailing comment columns when all required columns are present
    if (row.length > headers.length) {
      row = row.slice(0, headers.length);
      rows[i] = row;
    }
    if (row.length !== headers.length) {
      diagnostics.push({
        level: "error",
        message: `Expected ${headers.length} columns but found ${row.length}`,
        file: source.name,
        line: i + 2,
        column: headers[Math.min(row.length, headers.length - 1)],
        value: row.join(delimiter),
      });
    }
  }

  if (diagnostics.length > 0) {
    throw makeDatasetError(
      "DATASET_INVALID",
      `Structural CSV errors in "${source.name}"`,
      source.name,
      diagnostics,
    );
  }

  return {
    fileName: source.name,
    delimiter,
    headers,
    normalizedHeaders,
    rows,
  };
}

function hasAllHeaders(
  normalizedHeaders: readonly string[],
  required: readonly string[],
): boolean {
  const set = new Set(normalizedHeaders);
  return required.every((col) => set.has(col));
}

/**
 * Parses and classifies all dataset CSV files into required domain tables and
 * optional enrichment tables (`REQ-DATA-001`..`REQ-DATA-004`).
 *
 * @param csvFiles - Input CSV files from `DatasetSource`.
 * @param dialectOverrides - Optional per-filename dialect overrides.
 * @returns Classified CSV tables.
 */
export function classifyDatasetCsvs(
  csvFiles: readonly CsvSourceInput[],
  dialectOverrides?: Readonly<Record<string, CsvDialectOverride>>,
  options?: { readonly lenient?: boolean },
): ClassifiedDatasetCsvs {
  const lenient = options?.lenient ?? false;
  const requiredFound: Partial<
    Record<keyof typeof REQUIRED_HEADERS, ParsedCsvTable>
  > = {};
  const enrichments: ParsedCsvTable[] = [];
  const requiredKeys = Object.keys(REQUIRED_HEADERS) as Array<
    keyof typeof REQUIRED_HEADERS
  >;

  for (const file of csvFiles) {
    const table = parseCsvText(file, dialectOverrides?.[file.name]);
    const cols = table.normalizedHeaders;
    const matchedKind = requiredKeys.find((kind) =>
      hasAllHeaders(cols, REQUIRED_HEADERS[kind]),
    );

    if (matchedKind) {
      if (requiredFound[matchedKind]) {
        if (lenient) {
          requiredFound[matchedKind] = table;
          continue;
        }
        throw makeDatasetError(
          "DATASET_INVALID",
          `Duplicate ${matchedKind} CSV file "${file.name}"`,
          file.name,
          [
            {
              level: "error",
              message: `Duplicate ${matchedKind} CSV`,
              file: file.name,
              line: 1,
            },
          ],
        );
      }
      requiredFound[matchedKind] = table;
    } else if (cols.includes("citycode")) {
      enrichments.push(table);
    } else if (!lenient) {
      throw makeDatasetError(
        "DATASET_INVALID",
        `Unrecognized CSV "${file.name}": enrichment tables must include a "cityCode" column`,
        file.name,
        [
          {
            level: "error",
            message: 'Missing required "cityCode" column',
            file: file.name,
            line: 1,
            value: table.headers.join(","),
          },
        ],
      );
    }
  }

  const missing = requiredKeys.filter((kind) => !requiredFound[kind]);
  if (missing.length > 0) {
    throw makeDatasetError(
      "DATASET_INVALID",
      `Missing required CSV tables: ${missing.join(", ")}`,
      missing[0],
      missing.map((kind) => ({
        level: "error",
        message: `Missing required CSV table "${kind}"`,
        file: kind,
      })),
    );
  }

  return {
    cities: requiredFound.cities as ParsedCsvTable,
    transportModes: requiredFound.transportModes as ParsedCsvTable,
    transportModeSpeeds: requiredFound.transportModeSpeeds as ParsedCsvTable,
    transportNetwork: requiredFound.transportNetwork as ParsedCsvTable,
    enrichments,
  };
}
