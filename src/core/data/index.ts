/**
 * Core data ingestion entry point.
 * Exposes canonical CSV parsing, dataset file classification, and structured
 * data errors; no Vue, renderer, or scientific normalization yet.
 */

export * from "./csv-parse";
export * from "./dataset-controller";
export * from "./dataset-files";
export * from "./enrichment-index";
export * from "./errors";
export * from "./parse-values";
export * from "./prepared-data";
export * from "./speed-equation";
export * from "./validation";
