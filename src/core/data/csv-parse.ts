/**
 * Canonical CSV parsing for dataset ingestion.
 * Uses Papa Parse for RFC-4180 field parsing and dialect detection; adds
 * 1-based source line/column/value diagnostics with no silent row dropping.
 * Structural semantic validation (types/references) belongs to L5.
 */
import Papa from "papaparse";
import type { CsvDialectOverride, DatasetFileInput } from "./dataset-files";
import { DataError } from "./errors";

/** One structural diagnostic tied to an exact CSV cell. */
export interface CsvDiagnostic {
  readonly file: string;
  /** 1-based physical source line, counting quoted embedded newlines. */
  readonly line: number;
  /** 1-based CSV field/column index (or character column for syntax errors). */
  readonly column: number;
  /** Raw offending cell text or snippet. */
  readonly value: string;
  readonly message: string;
}

/** One parsed CSV row retaining its physical source line and raw cell strings. */
export interface CsvRow {
  readonly sourceLine: number;
  readonly values: readonly string[];
  readonly record: Readonly<Record<string, string>>;
}

/** Parsed CSV table with header, raw rows, resolved delimiter, and diagnostics. */
export interface CsvTable {
  readonly name: string;
  readonly delimiter: string;
  readonly header: readonly string[];
  readonly rows: readonly CsvRow[];
  readonly diagnostics: readonly CsvDiagnostic[];
}

/** Aggregate outcome of parsing a bundle of CSV files. */
export interface CsvParseOutcome {
  readonly tables: readonly CsvTable[];
  readonly diagnostics: readonly CsvDiagnostic[];
  /** True when every inspected CSV has zero structural diagnostics. */
  readonly ok: boolean;
}

const CANDIDATE_DELIMITERS = [",", ";", "\t", "|"] as const;
const DETECTION_SAMPLE_LINES = 25;
const MIN_PLAUSIBLE_FIELDS = 2;

function countNewlines(text: string, start: number, end: number): number {
  let count = 0;
  for (let i = start; i < end; i += 1) {
    if (text.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

interface DelimiterScore {
  readonly delimiter: string;
  readonly score: number;
}

/**
 * Scores candidate delimiters on the first non-empty sample lines.
 * A delimiter is plausible only when it yields a consistent number of fields
 * (>= 2) across the sample; ties indicate an ambiguous dialect.
 */
function scoreDelimiter(text: string, delimiter: string): DelimiterScore {
  const lines = text.split(/\r?\n/).filter((line) => line.length > 0);
  const sample = lines.slice(0, DETECTION_SAMPLE_LINES);
  if (sample.length === 0) return { delimiter, score: 0 };

  const counts = sample.map((line) => {
    const parsed = Papa.parse<string[]>(line, {
      delimiter,
      header: false,
      skipEmptyLines: false,
      dynamicTyping: false,
    });
    return parsed.data[0]?.length ?? 0;
  });
  const first = counts[0] ?? 0;
  if (first < MIN_PLAUSIBLE_FIELDS) return { delimiter, score: 0 };
  const consistent = counts.filter((count) => count === first).length;
  // Require a strong majority; penalize rows that disagree with the header field count.
  return { delimiter, score: consistent - (sample.length - consistent) * 2 };
}

/** Resolves the delimiter or raises `DATASET_AMBIGUOUS_DIALECT` on a tie. */
function resolveDelimiter(
  file: DatasetFileInput,
  override?: CsvDialectOverride,
): string {
  const explicit = override?.delimiter ?? file.dialect?.delimiter;
  if (explicit !== undefined) {
    if (explicit.length === 0) {
      throw new DataError(
        "DATASET_AMBIGUOUS_DIALECT",
        "Explicit CSV delimiter must not be empty",
        {
          source: file.name,
          fatal: true,
        },
      );
    }
    return explicit;
  }

  const scores = CANDIDATE_DELIMITERS.map((delimiter) =>
    scoreDelimiter(file.text, delimiter),
  );
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];
  if (!best || best.score <= 0) return ",";
  const tied = scores.filter((candidate) => candidate.score === best.score);
  if (tied.length > 1) {
    throw new DataError(
      "DATASET_AMBIGUOUS_DIALECT",
      `Ambiguous CSV dialect in ${file.name}: candidate delimiters ${tied.map((t) => JSON.stringify(t.delimiter)).join(", ")} tie; provide an explicit delimiter`,
      {
        details: { candidates: tied.map((t) => t.delimiter), scores },
        source: file.name,
        fatal: true,
      },
    );
  }
  return best.delimiter;
}

function syntaxDiagnostic(
  file: string,
  line: number,
  column: number,
  value: string,
  message: string,
): CsvDiagnostic {
  return { file, line, column, value, message };
}

/** Converts Papa Parse syntax errors into cell-level diagnostics. */
function papaDiagnostics(
  file: string,
  text: string,
  rowStart: number,
  rowEnd: number,
  errors: readonly Papa.ParseError[],
): CsvDiagnostic[] {
  const baseLine = countNewlines(text, 0, rowStart) + 1;
  return errors.map((error) => {
    const offset = rowStart + Math.max(0, error.index ?? 0);
    const line =
      baseLine + countNewlines(text, rowStart, Math.min(offset, rowEnd));
    const lineStart = text.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
    const column = offset - lineStart + 1;
    const value = text.slice(offset, Math.min(offset + 32, text.length));
    return syntaxDiagnostic(
      file,
      line,
      column,
      value,
      `${error.code ?? "CSV_ERROR"}: ${error.message}`,
    );
  });
}

/**
 * Parses one CSV file with exact source diagnostics.
 * No rows are skipped or coerced; all structural issues are reported in
 * `diagnostics` so callers fail explicitly without partial publication.
 * @param file - Named CSV source text, optionally carrying an explicit dialect.
 * @param options - Optional global dialect override and detection sample size.
 * @returns Header, raw rows, resolved delimiter, and cell-level diagnostics.
 */
export function parseCsvTable(
  file: DatasetFileInput,
  options: { dialect?: CsvDialectOverride } = {},
): CsvTable {
  const delimiter = resolveDelimiter(file, options.dialect);
  const diagnostics: CsvDiagnostic[] = [];
  const rows: CsvRow[] = [];
  let cursor = 0;

  Papa.parse<string[]>(file.text, {
    delimiter,
    header: false,
    skipEmptyLines: false,
    dynamicTyping: false,
    step: (result) => {
      const rowStart = cursor;
      const rowEnd = result.meta.cursor ?? rowStart;
      const values = result.data ?? [];
      // Papa Parse step emits one synthetic empty row after a terminal line
      // break with no cursor advance; that is not a source row.
      if (
        rowEnd === rowStart &&
        values.length === 1 &&
        values[0] === "" &&
        result.errors.length === 0
      ) {
        return;
      }
      const sourceLine = countNewlines(file.text, 0, rowStart) + 1;
      rows.push({ sourceLine, values, record: {} });
      diagnostics.push(
        ...papaDiagnostics(
          file.name,
          file.text,
          rowStart,
          rowEnd,
          result.errors,
        ),
      );
      cursor = rowEnd;
    },
  });

  if (rows.length === 0) {
    diagnostics.push(
      syntaxDiagnostic(file.name, 1, 1, "", "Empty CSV: missing header row"),
    );
    return { name: file.name, delimiter, header: [], rows: [], diagnostics };
  }

  const header = rows[0]?.values ?? [];
  const dataRows = rows.slice(1);
  const seen = new Set<string>();
  header.forEach((name, index) => {
    if (name.length === 0) {
      diagnostics.push(
        syntaxDiagnostic(
          file.name,
          1,
          index + 1,
          name,
          "Empty header column name",
        ),
      );
    }
    if (seen.has(name)) {
      diagnostics.push(
        syntaxDiagnostic(
          file.name,
          1,
          index + 1,
          name,
          `Duplicate header column: ${name}`,
        ),
      );
    }
    seen.add(name);
  });

  for (const row of dataRows) {
    const record: Record<string, string> = {};
    header.forEach((name, column) => {
      record[name] = row.values[column] ?? "";
    });
    (row as { record: Readonly<Record<string, string>> }).record = record;

    if (row.values.length !== header.length) {
      const short = row.values.length < header.length;
      diagnostics.push(
        syntaxDiagnostic(
          file.name,
          row.sourceLine,
          short ? row.values.length + 1 : header.length + 1,
          short ? "" : (row.values[header.length] ?? ""),
          `Column count mismatch: expected ${header.length}, found ${row.values.length}`,
        ),
      );
    }
  }

  return { name: file.name, delimiter, header, rows: dataRows, diagnostics };
}

/**
 * Parses all CSV inputs and aggregates their structural diagnostics.
 * @param files - Named CSV source texts.
 * @param options - Optional global dialect override.
 * @returns Per-file tables, combined diagnostics, and an `ok` flag.
 */
export function parseCsvFiles(
  files: readonly DatasetFileInput[],
  options: { dialect?: CsvDialectOverride } = {},
): CsvParseOutcome {
  const tables = files.map((file) => parseCsvTable(file, options));
  const diagnostics = tables.flatMap((table) => table.diagnostics);
  return { tables, diagnostics, ok: diagnostics.length === 0 };
}
