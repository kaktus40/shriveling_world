/**
 * Core event contracts.
 * Defines typed observable events emitted by the session/orchestrator without
 * exposing mutable internal runtime state.
 */
import type { CoreError } from "./errors";

export type CoreEventType =
  | "dataset"
  | "runtime"
  | "replay"
  | "selection"
  | "query"
  | "error";

/** Generic event envelope with a read-only payload. */
export interface CoreEventBase<TType extends CoreEventType, TPayload> {
  readonly type: TType;
  readonly payload: Readonly<TPayload>;
}

/** Discriminated union of all core events emitted through session subscriptions. */
export type CoreEvent =
  | CoreEventBase<
      "dataset",
      { status: "loading" | "ready" | "replaced" | "failed" }
    >
  | CoreEventBase<
      "runtime",
      { status: "idle" | "running" | "disposed"; profile: "webgpu" | "webgl2" }
    >
  | CoreEventBase<"replay", { reason: string; dirtyScopes: readonly string[] }>
  | CoreEventBase<"selection", { cityIndex: number | null }>
  | CoreEventBase<
      "query",
      { requestId: string; status: "pending" | "done" | "cancelled" }
    >
  | CoreEventBase<"error", CoreError>;
