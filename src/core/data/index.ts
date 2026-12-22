/**
 * Core data ingestion entry point.
 * Exposes canonical CSV parsing, dataset file classification, and structured
 * data errors; no Vue, renderer, or scientific normalization yet.
 */

export * from "./csv-parse";
export * from "./dataset-files";
export * from "./errors";
export * from "./validation";
