/**
 * @module src/contracts/events
 * Typed event contracts emitted by the core orchestrator.
 */

import type { CoreError } from "./errors.js";

/** Event categories exposed by `Orchestrator.subscribe`. */
export const CORE_EVENT_TYPES = [
  "dataset",
  "runtime",
  "replay",
  "selection",
  "query",
  "error",
] as const;

/** Event category union. */
export type CoreEventType = (typeof CORE_EVENT_TYPES)[number];

/** Base payload for dataset lifecycle events. */
export interface DatasetEvent {
  readonly type: "dataset";
  readonly phase: "validate" | "prepare" | "ready" | "cleared";
}

/** Base payload for runtime lifecycle events. */
export interface RuntimeEvent {
  readonly type: "runtime";
  readonly status: "initialized" | "disposed";
}

/** Base payload for replay execution events. */
export interface ReplayEvent {
  readonly type: "replay";
  readonly status: "scheduled" | "running" | "settled";
  readonly executedGenerators?: readonly string[];
}

/** Base payload for city selection events. */
export interface SelectionEvent {
  readonly type: "selection";
  readonly cityIndex: number | null;
}

/** Base payload for asynchronous query worker events. */
export interface QueryEvent {
  readonly type: "query";
  readonly matchedCityIndexes: readonly number[];
}

/** Base payload for error events. */
export interface ErrorEvent {
  readonly type: "error";
  readonly error: CoreError;
}

/** Discriminated union of all core events. */
export type CoreEvent =
  | DatasetEvent
  | RuntimeEvent
  | ReplayEvent
  | SelectionEvent
  | QueryEvent
  | ErrorEvent;

/** Typed event listener callback. */
export type CoreEventListener = (event: CoreEvent) => void;
