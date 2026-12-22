# Refonte GPGPU-first — Documentation index

This folder contains the rebuild documentation for the GPGPU-first Shriveling World refactor. It is structured around one general normative specification and a TDD-first delivery.

## Current documents

1. [`specification-refonte-gpgpu-first.md`](./specification-refonte-gpgpu-first.md) — **single normative general specification** (scope, scientific model/formulas, core/display boundary, orchestration, memory/replay, GPU/runtime contract, UI interaction contract, tooling baseline).
2. [`specification-detaillee-exigences.md`](./specification-detaillee-exigences.md) — detailed numbered requirements (`REQ-*`), generator manifest contract, full per-generator contracts, diagrams, and traceability.
3. [`lotissement-travaux.md`](./lotissement-travaux.md) — TDD-first work lots (checkboxes).
4. [`carnet-tests-refonte-gpgpu.md`](./carnet-tests-refonte-gpgpu.md) — automated/parity/performance test notebook.
5. [`carnet-tests-visuel-manuel.md`](./carnet-tests-visuel-manuel.md) — manual visual regression notebook.

## Working rules (this rebuild phase)

- General spec first, then detailed numbered spec, then tests, then implementation.
- The general spec is the source of truth for scope, model formulas, invariants, and architectural boundaries.
- Generator manifests must follow the contract elements defined by the general spec; full per-generator contracts are defined in the detailed spec.
- Generators are self-contained folders (`manifest.json`/`yaml`/`toml` + uniform `index.ts` entry point + shaders for GPU/hybrid); `ShrivelingCore` creation reads all manifests to build the DAG, then calls `init(context)` in DAG order before any `run()` (general spec sections 7.5–7.6).
- WebGPU and WebGL2 may use different implementation paths but must satisfy the same contract and equivalent outputs within documented tolerances.
- No memory snapshot copies for UI consistency; the orchestrator publishes updated outputs atomically when a replay completes.

## Status

- Legacy source code and tests were removed to restart from a clean slate (tooling kept).
- On 2026-12-22, the partial implementation and tests from L1–L10 were also removed to restart directly on the generator package architecture. Only documentation and tooling remain.
- The work breakdown (`lotissement-travaux.md`) is reset: every implementation lot is unchecked and starts again from L1-CONTRACTS.
