# Manual Visual Regression Notebook — GPGPU-first Rebuild

## 1. Purpose

Validate visual and interaction behaviors that automated assertions cannot fully
cover (3D rendering, readability, perceptual coherence, interaction comfort).

Complements the automated notebook; does not replace generator/parity tests.

## 2. Prerequisites

- Local build or preview running the test scenario.
- Reference dataset available (`DS-PARITY-20` minimum).
- Record tested profile (`webgpu` or `webgl2`) and renderer (`Babylon` or `Three`).
- Record browser/OS/GPU.

## 3. Protocol

- Run each case in `webgpu` then `webgl2` (when available).
- Run at least one pass on Babylon and one on Three.
- Record `PASS`, `FAIL`, or `BLOCKED`.
- Capture a screenshot on `FAIL`.
- For dirty/replay scenarios, verify no flash or partial state is visible.

## 4. Visual case matrix (REQ-aligned)

| ID | REQ | Scenario | Steps | Expected result | Status | Notes |
|---|---|---|---|---|---|---|
| TV-001 | REQ-UI-001 | Explicit load | Open app, select dataset+profile, click load | No autoload; loading starts only on explicit action | NOT RUN | |
| TV-002 | REQ-UI-002 | CSV diagnostics | Load invalid fixture | Visible error with file/line/column/value; previous state preserved if applicable | NOT RUN | |
| TV-003 | REQ-UI-003 | Initial globe render | Load DS-PARITY-20 | Globe/countries/cities/cones/curves/labels visible per defaults | NOT RUN | |
| TV-004 | REQ-UI-004 | Visibility toggles | Toggle countries/cities/cones/curves/labels | Each layer hides/shows without artifacts | NOT RUN | |
| TV-005 | REQ-UI-005 | City hover | Hover a city | Compact tooltip; camera does not move | NOT RUN | |
| TV-006 | REQ-UI-005 | Selection + explicit focus | Click city then focus action | Click selects/opens inspection; camera moves only on explicit focus | NOT RUN | |
| TV-007 | REQ-UI-006 | Selection persistence | Change year then projection | Selection retained; inspection refreshed | NOT RUN | |
| TV-008 | REQ-SYS-001, REQ-UI-004 | Year changes | Change year repeatedly | Cones/curves update coherently; no mixed primitives | NOT RUN | |
| TV-009 | REQ-SYS-001, REQ-UI-004, REQ-GEN-017, REQ-GEN-021, REQ-GEN-022 | Projection changes | Change projection/blend | Projected geometry coherent (projection-only replay, no flicker/re-extrusion) | NOT RUN | |
| TV-010 | REQ-ORCH-005 | Coalescing visible | Drag year slider rapidly | No excessive flicker; final state coherent | NOT RUN | |
| TV-011 | REQ-UI-007 | Queryer | Search/filter cities | Readable results; no obvious stale flash | NOT RUN | |
| TV-012 | REQ-DATA-008 | Dataset replacement | Load A then B | No mixing of old/new primitives | NOT RUN | |
| TV-013 | REQ-GPU-004 | Render/profile fallback | Test unsupported/non-optimal profile | Clear message/fallback; no crash | NOT RUN | |
| TV-014 | REQ-SYS-004 | Perceived fluidity | Change year/projection on DS-PARITY-20 | Fluid response (<100 ms target; note perceived delay if exceeded) | NOT RUN | |
| TV-015 | REQ-GEN-015/016 | Visual O7 validation | Compare exhaustive then O7 (if switch available) | No visible cone/network difference | NOT RUN |
| TV-016 | REQ-CORE-001 | Multi-instance rendering | Mount 2 independent orchestrators on one page (Babylon + Three or 2 datasets) | Both viewports render and update independently without cross-talk | NOT RUN |
| TV-017 | REQ-GEN-020, REQ-GEN-021 | Curve render modes | Switch between polyline (line width), 2-vertex ribbon, and tube | Curves remain legible and smooth across year and projection changes | NOT RUN | |

## 5. Execution log

| Date | Commit | Environment | Renderer | Profile | Cases | Overall result | Notes |
|---|---|---|---|---|---|---|---|
| TBD | TBD | TBD | Babylon | webgpu/webgl2 | TBD | NOT RUN | |
| TBD | TBD | TBD | Three | webgpu/webgl2 | TBD | NOT RUN | |
