# Refonte GPGPU-first — Documentation index

This folder contains the rebuild documentation for the GPGPU-first Shriveling World refactor. It is structured around one general normative specification and a TDD-first delivery.

## Current documents

1. [`general-specification.md`](./general-specification.md) — **single normative general specification** (scope, scientific model/formulas, core/display boundary, orchestration, memory/replay, GPU/runtime contract, UI interaction contract, tooling baseline).
2. [`detailed-specification.md`](./detailed-specification.md) — detailed numbered requirements (`REQ-*`), generator manifest contract, full per-generator contracts, diagrams, and traceability.
3. [`work-breakdown.md`](./work-breakdown.md) — TDD-first work lots (checkboxes).
4. [`automated-test-notebook.md`](./automated-test-notebook.md) — automated/parity/performance test notebook.
5. [`manual-visual-test-notebook.md`](./manual-visual-test-notebook.md) — manual visual regression notebook.

## Working rules (this rebuild phase)

- General spec first, then detailed numbered spec, then tests, then implementation.
- The general spec is the source of truth for scope, model formulas, invariants, and architectural boundaries.
- Generator manifests must follow the contract elements defined by the general spec; full per-generator contracts are defined in the detailed spec.
- Generators are self-contained folders (`manifest.json` + uniform `index.ts` entry point + shaders for GPU/hybrid); `ShrivelingCore` creation reads all manifests to build the DAG, then calls `init(context)` in DAG order before any `run()` (general spec sections 7.5–7.6).
- WebGPU and WebGL2 may use different implementation paths but must satisfy the same contract and equivalent outputs within documented tolerances.
- No memory snapshot copies for UI consistency; the orchestrator publishes updated outputs atomically when a replay completes.

## Status

- Legacy source code and tests were removed to restart from a clean slate (tooling kept).
- On 2026-12-22, the partial implementation and tests from L1–L10 were also removed to restart directly on the generator package architecture. Only documentation and tooling remain.
- The work breakdown (`work-breakdown.md`) is reset: every implementation lot is unchecked and starts again from L1-CONTRACTS.
