/**
 * Dataset file classification.
 * Maps filenames to the required CSV kinds, optional enrichment CSVs, and
 * optional GeoJSON inputs. Filename matching is case-insensitive on the stem
 * so version suffixes (`_v01`, `_v11`, `_1M_v15`) remain supported.
 */
import { DataError } from "./errors";

/** Explicit CSV dialect supplied by the caller when detection is ambiguous. */
export interface CsvDialectOverride {
  readonly delimiter?: string;
}

/** A named source text provided to dataset ingestion. */
export interface DatasetFileInput {
  readonly name: string;
  readonly text: string;
  /** Optional explicit CSV dialect for this file when detection is ambiguous. */
  readonly dialect?: CsvDialectOverride;
}

/** The four mandatory CSV inputs of one operational dataset. */
export const REQUIRED_CSV_KINDS = [
  "cities",
  "transportModes",
  "transportModeSpeeds",
  "transportNetwork",
] as const;

/** Required CSV kind identifier. */
export type RequiredCsvKind = (typeof REQUIRED_CSV_KINDS)[number];

/** Required and optional inputs classified from one dataset bundle. */
export interface ClassifiedDatasetFiles {
  readonly required: Readonly<
    Record<RequiredCsvKind, DatasetFileInput | undefined>
  >;
  readonly enrichments: readonly DatasetFileInput[];
  readonly geojson: readonly DatasetFileInput[];
  readonly unrecognized: readonly DatasetFileInput[];
}

const REQUIRED_PREFIXES: Readonly<Record<RequiredCsvKind, string>> = {
  cities: "cities",
  transportModes: "transport_modes",
  transportModeSpeeds: "transport_mode_speed",
  transportNetwork: "transport_network",
};

function basename(name: string): string {
  return name.split(/[\\/]/).pop() ?? name;
}

/** Returns the required CSV kind for a filename, or `undefined` for optional inputs. */
export function requiredCsvKindForName(
  name: string,
): RequiredCsvKind | undefined {
  const lower = basename(name).toLowerCase();
  if (!lower.endsWith(".csv")) return undefined;
  for (const kind of REQUIRED_CSV_KINDS) {
    if (lower.startsWith(REQUIRED_PREFIXES[kind])) return kind;
  }
  return undefined;
}

/**
 * Classifies a dataset bundle and rejects missing or duplicated required CSVs.
 * @param files - Named dataset source texts (CSV and optional GeoJSON).
 * @returns Required slots plus optional enrichment CSVs and GeoJSON files.
 */
export function classifyDatasetFiles(
  files: readonly DatasetFileInput[],
): ClassifiedDatasetFiles {
  const required: Partial<Record<RequiredCsvKind, DatasetFileInput>> = {};
  const enrichments: DatasetFileInput[] = [];
  const geojson: DatasetFileInput[] = [];
  const unrecognized: DatasetFileInput[] = [];

  for (const file of files) {
    const lower = basename(file.name).toLowerCase();
    const kind = requiredCsvKindForName(file.name);
    if (kind) {
      if (required[kind]) {
        throw new DataError(
          "DATASET_INVALID",
          `Duplicate required CSV for ${kind}: ${required[kind]?.name}, ${file.name}`,
          {
            details: { kind, files: [required[kind]?.name, file.name] },
            source: file.name,
            fatal: true,
          },
        );
      }
      required[kind] = file;
    } else if (lower.endsWith(".csv")) {
      enrichments.push(file);
    } else if (lower.endsWith(".geojson") || lower.endsWith(".json")) {
      geojson.push(file);
    } else {
      unrecognized.push(file);
    }
  }

  const missing = REQUIRED_CSV_KINDS.filter((kind) => !required[kind]);
  if (missing.length > 0) {
    throw new DataError(
      "DATASET_INVALID",
      `Missing required CSV input(s): ${missing.join(", ")}`,
      {
        details: { missing },
        fatal: true,
      },
    );
  }

  return {
    required: required as Readonly<Record<RequiredCsvKind, DatasetFileInput>>,
    enrichments,
    geojson,
    unrecognized,
  };
}
