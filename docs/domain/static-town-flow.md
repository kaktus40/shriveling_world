# Static Town Flow

## TL;DR
- Canonical domain index: [`docs/domain/README.md`](README.md)
- Static-town produces the reusable city invariants for cones and curves.
- This is the upstream contract before yearly replay.

This document tracks the static-town path from dataset preparation to the
reusable city invariants consumed by the later replay stages.

It is the upstream counterpart to the final display flow documents.

## Flow Diagram

![Static town flow](diagrams/runtime/static-town-flow.svg)

## Stage Table

| Static town precompute | Prepared dataset, sector count, neighbor limit | GPU-native static-town contract | Runtime precompute | GPU (RTT+TF) | GPU (Compute) | Builds city matrices, nearest-neighbor atlas, and coneLengthMeters on GPU; CPU oracle used for parity/tests. |

## Replay Rules

- Dataset change: replay `static-town-precompute`.
- Static topology option change: replay `static-town-precompute`.
- Year change: reuse `static-town-precompute`, then replay `dynamic-town-precompute`.

## Scientific Rewrite Notes

- `cityNed2EcefMatrices` stays a single `cityCount * 16` matrix buffer.
- The runtime output keeps only the lookup data needed by downstream shaders; dense pairwise work stays internal to the build.
- WebGPU static-town outputs are validated by browser readback in parity mode.
- WebGL2 uses the same production contract through transform feedback.
- The CPU reference is test-only; production static-town is GPU-only.
- Detailed checklist: [`docs/lots/scientific-dataset-enrichment-todolist.md`](../lots/scientific-dataset-enrichment-todolist.md).

## Files Involved

- WebGPU and WebGL2 static-town outputs are validated by browser readback in parity mode against CPU oracle.
- The CPU reference is test-only; production static-town is GPU-only for both profiles.
- [`docs/runtime/browser-gpu-runtime-stage-matrix.md`](../runtime/browser-gpu-runtime-stage-matrix.md)
