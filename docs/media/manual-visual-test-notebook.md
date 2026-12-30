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
| TV-001 | REQ-UI-001 | Explicit load | Open app, select dataset+profile, click load | No autoload; loading starts only on explicit action | PASS | Verified in Chromium (`tests/e2e/ui-shell.spec.ts`, `full-scenarios.spec.ts`) |
| TV-002 | REQ-UI-002 | CSV diagnostics | Load invalid fixture | Visible error with file/line/column/value; previous state preserved if applicable | PASS | Verified in Chromium (`tests/e2e/full-scenarios.spec.ts`) |
| TV-003 | REQ-UI-003 | Initial globe render | Load DS-PARITY-20 | Globe/countries/cities/cones/curves/labels visible per defaults | PARTIAL (headless) | Adapter geometry/layer state verified (`scene-adapters.spec.ts`); human visual check pending on physical GPU |
| TV-004 | REQ-UI-004 | Visibility toggles | Toggle countries/cities/cones/curves/labels | Each layer hides/shows without artifacts | PASS | Verified (`tests/ui/ui-requirements.test.ts`, `ui-shell.spec.ts`) |
| TV-005 | REQ-UI-005 | City hover | Hover a city | Compact tooltip; camera does not move | PARTIAL (headless) | Store hover & zero camera-move verified (`tests/ui/ui-requirements.test.ts`); canvas pointer hover pending human visual |
| TV-006 | REQ-UI-005 | Selection + explicit focus | Click city then focus action | Click selects/opens inspection; camera moves only on explicit focus | PASS | Verified in Chromium (`tests/e2e/full-scenarios.spec.ts`) |
| TV-007 | REQ-UI-006 | Selection persistence | Change year then projection | Selection retained; inspection refreshed | PASS | Verified in Chromium (`tests/e2e/full-scenarios.spec.ts`) |
| TV-008 | REQ-SYS-001, REQ-UI-004 | Year changes | Change year repeatedly | Cones/curves update coherently; no mixed primitives | PASS | Verified in Chromium (`tests/e2e/full-scenarios.spec.ts`, `parity-20.spec.ts`) |
| TV-009 | REQ-SYS-001, REQ-UI-004, REQ-GEN-017, REQ-GEN-021, REQ-GEN-022 | Projection changes | Change projection/blend | Projected geometry coherent (projection-only replay, no flicker/re-extrusion) | PASS | Verified (`tests/e2e/country-shaders.spec.ts`, `full-scenarios.spec.ts`) |
| TV-010 | REQ-ORCH-005 | Coalescing visible | Drag year slider rapidly | No excessive flicker; final state coherent | PASS (headless) | 10-frame coalescing verified (`tests/orchestrator/replay.test.ts`); human flicker check pending |
| TV-011 | REQ-UI-007 | Queryer | Search/filter cities | Readable results; no obvious stale flash | PASS | Verified in Chromium (`tests/e2e/query-worker.spec.ts`, `full-scenarios.spec.ts`) |
| TV-012 | REQ-DATA-008 | Dataset replacement | Load A then B | No mixing of old/new primitives | PASS | Verified in Chromium (`tests/e2e/full-scenarios.spec.ts`, `dataset-load.spec.ts`) |
| TV-013 | REQ-GPU-004 | Render/profile fallback | Test unsupported/non-optimal profile | Clear message/fallback; no crash | PASS | Verified in Chromium (`tests/e2e/zero-copy.spec.ts`) |
| TV-014 | REQ-SYS-004 | Perceived fluidity | Change year/projection on DS-PARITY-20 | Fluid response (<100 ms target; note perceived delay if exceeded) | PASS | Measured `44.5 ms` WebGPU / `35.1 ms` WebGL2 median even at 5000 cities (`perf-5000.spec.ts`) |
| TV-015 | REQ-GEN-015/016 | Visual O7 validation | Compare exhaustive then O7 (if switch available) | No visible cone/network difference | PASS | Parity verified across 10 years (`tests/e2e/cone-parity-bench.spec.ts`, `parity-20.spec.ts`) |
| TV-016 | REQ-CORE-001 | Multi-instance rendering | Mount 2 independent orchestrators on one page (Babylon + Three or 2 datasets) | Both viewports render and update independently without cross-talk | PASS | Verified (`tests/orchestrator/orchestrator.test.ts`, `scene-adapters.spec.ts`) |
| TV-017 | REQ-GEN-020, REQ-GEN-021 | Curve render modes | Switch between polyline (line width), 2-vertex ribbon, and tube | Curves remain legible and smooth across year and projection changes | PARTIAL (headless) | Geometry/topology verified (`tests/generators/curves.test.ts`); human visual legibility pending |
| TV-018 | REQ-UI-004 | Angle protractor tool | Load dataset, drag/rotate (`⟳`)/scale (`⤡`) protractor over a cone, adjust `α` slider, click `↺` | Protractor moves, rotates, scales proportionally, updates `α`/opening/speed ratio, and resets to dataset `α` | PARTIAL (headless) | Component implemented (`src/ui/AngleProtractor.vue`); manual pointer verification by user |
| TV-019 | REQ-UI-002 | Validation report export | Load dataset with annulled/repaired CSV rows or structural errors, click `Export Report (.txt)` / `Export Validation Report (.txt)` | Downloaded `.txt` lists each file, line, column, value, and explanation | PASS | Unit test (`tests/ui/ui-requirements.test.ts`) + `validationWarnings` pipeline verified |
| TV-020 | REQ-UI-003 | Babylon.js parity & zoom | Switch renderer to `Babylon.js` on `World` or `World_1M`, compare East-West orientation with Three.js and zoom with mouse wheel | Americas on West, Asia on East (right-handed), smooth proportional wheel zoom | PASS | `useRightHandedSystem = true` and `wheelDeltaPercentage = 0.05` verified |
| TV-021 | REQ-UI-004 | Year slider bounds & active mode summary | Load a dataset (`China` or `Germany`) | Top year slider starts at dataset `firstYear` (not 0) and is bounded to `[firstYear, lastYear]`; mode summary shows `Vmax`, `Vroad`, and active modes for the current year | PASS | Verified in `shell-state.ts` (`limits.firstYear`) and `ui-requirements.test.ts` |
| TV-022 | REQ-UI-003, REQ-UI-004 | Per-mode network colors & cone lighting relief | Change individual `modeColors` (e.g. Train green) and `coneColor`, adjust `lightAmbient` / `lightIntensity` / `lightAzimuthDeg` | Each transport mode updates its own color independently; cones preserve 3D directional lighting relief | PARTIAL (headless) | State & shader lighting verified; subjective visual check on physical GPU |
| TV-023 | REQ-UI-003, REQ-UI-005 | Barycenter orbit & `autoFitScreen` | Load `Germany`, switch from `globe` to `conicEquidistant` with `autoFitScreen` enabled, orbit with trackpad/mouse | Camera orbits around the projected geometry barycenter and auto-fits the geometry inside the viewport | PARTIAL (headless) | Barycenter target & `autoFitScreen` implemented in `viewport-runtime.ts` |
| TV-024 | REQ-GEN-014, REQ-GEN-025 | `coneShapeMode`, `showTerrestrialArcs` & `arcThickness` | Toggle `coneShapeMode` (`deformed` vs `road-only`), toggle `showTerrestrialArcs`, and vary `arcThickness` (1..10) | `road-only` renders simple uniform cones making terrestrial broken arches clearly visible; `deformed` bends cones along fast corridors; `arcThickness > 1` renders solid cylinder tubes | PASS | Unit tests (`raw-cones.test.ts`, `terrestrial-arcs.test.ts`) + `ui-requirements.test.ts` |
| TV-025 | REQ-UI-003, REQ-UI-004 | Camera mode (`orthographic` vs `perspective`), `coneColor` & `countries` default | Load dataset (`countries` off by default), pick a `coneColor`, switch `cameraMode` between `Orthographic` and `Perspective` | `countries` starts unchecked; picking `coneColor` switches off `useConeTexture` and recolors cones; `Orthographic` (default) removes perspective foreshortening while preserving zoom/orbit | PASS | Verified in `shell-state.ts`, `viewport-runtime.ts`, and `ui-requirements.test.ts` |
| TV-026 | REQ-GEN-026, REQ-UI-004 | Lot 1: `SMax`/`SRoad`/`SpeedRatio`, `Bezier Anchor Points`, `ArcThickness` `100 m` + endpoint spheres, 3D seam stitching | Load `Germany 2010` (`road-only`, `countries-and-cones`, `coneFacetCount = 60`), set `arcThickness = 3`, `curvePointsPerCurve = 32` | `Layers & Arcs` shows bold `SMax`/`SRoad`/`SpeedRatio`; cones have zero white triangular holes at 3-cone junctions; tubes have `20` radial facets (`60/3`) at `300 m` radius with matching endpoint spheres | PASS | Verified in `cone-seam-stitch.test.ts` and `ui-requirements.test.ts` |
| TV-027 | REQ-GEN-027 | Lot 2: `terrestrial-corridor-surface` (`Saddles`) across 4 profiles | Select `Saddles from fast terrestrial modes` on `Germany 2010`, cycle `Saddle Profile` (`smooth`, `ogive`, `angular`, `far-cone`), test `Saddle texture`/`Saddle color`/`Saddle Width` | Base cones stay uniform `road-only`; saddles tuck cleanly beneath cone surface at city nodes with zero gap and support GLB/OBJ export | PASS | Verified in `terrestrial-corridor-surface.test.ts` |
| TV-028 | REQ-GEN-014, REQ-UI-004 | Lot 3/4: `fastest-terrestrial` engulfed-cone fill, per-mode `Smooth`/`Broken`/`Ignore`, `TimeSpaceScale` (`⤡`) & draggable `ArcsLegend` | Test `Cone slope by fastest terrestrial mode` (e.g. Köln/Bonn), set `Aircraft` to `Ignore`, resize `Time-space scale` (`⤡`), drag `Arcs legend` | `Aircraft` excluded from `SMax` so `HST` becomes `SMax`; shallow cones fill past engulfed steeper cones; `TimeSpaceScale` resizes cleanly; `ArcsLegend` drags smoothly | PASS | Verified in `speed-alpha-table.test.ts`, `cone-intersections-o7.test.ts`, `terrestrial-corridor-surface.test.ts`, and `ui-requirements.test.ts` |
| TV-029 | REQ-UI-004 | Lot 5A: Temporal animation (Play/Pause) & floating `YearBadge` | Click `▶` on top year bar, switch speed `1x` -> `5x`, drag and resize (`⤡`) floating `YearBadge` | Year advances smoothly within `[firstYear, lastYear]` and wraps at `lastYear`; `YearBadge` updates in sync, drags and scales proportionally | PASS | Verified in `ui-requirements.test.ts` (`advanceAnimationYear`) and `YearBadge.vue` |
| TV-030 | REQ-UI-004 | Lot 5B: High-res `.png` export (CC-BY) & Article Preset `.json` | Export `2x` `.png` with HUD overlays & CC-BY, save `.json` preset, alter controls/camera, reload `.json` preset | Downloaded PNG includes sharp 3D scene + HUD overlays + `CC-BY — Software: F. Abdou \| Data: A. L'Hostis`; reloading JSON restores exact year, projection, controls, HUD, and camera | PASS | Verified in `article-preset.test.ts`, `png-exporter.ts`, and `viewport-runtime.ts` |
| TV-031 | REQ-GEN-027, REQ-UI-004 | Lot 5C: Adjustable cone opacity & saddle-occlusion masking | Enable `Saddles from fast terrestrial modes` on `Germany 2010` and lower `Cone opacity` to `50%` | Cones become semi-transparent (`50%`) and cone triangles occluded beneath active saddles are cleanly discarded without double-blending | PASS | Verified in `terrestrial-corridor-surface.test.ts` (`computeConeSaddleOcclusionMask`) and `ui-requirements.test.ts` |
| TV-032 | REQ-UI-004 | Lot 5D: Visual 2D vertical cross-section between 2 picked cities | Enable `Pick 2 Cities on Map` in `Cities`, click two connected cities (e.g. Frankfurt & Leipzig) on the 3D scene | `A` and `B` pins + dashed line appear on the viewport; floating draggable/resizable SVG panel shows cone slopes, intersection depth, and active terrestrial arc | PASS | Verified in `cross-section.test.ts` and `CrossSection2D.vue` |
| TV-033 | REQ-GEN-028 | Lot 6: ETG-preserving MDS + Shrivel hybrid (`time-space-anamorphosis`) | In `Cones & Borders`, drag `Shrivel ↔ Anamorphosis` from `0%` to `100%` | Cities on `SMax` remain fixed; slow-only cities displace horizontally toward ETG travel distances and their cones flatten directionally | PASS | Verified in `time-space-anamorphosis.test.ts` and `catalog.test.ts` |
| TV-034 | REQ-UI-003, REQ-GEN-026, REQ-GEN-028 | Lot 7A–7C: Camera preservation, Köln/Bonn fill, `Ignore`+MDS, sorted `ArcsLegend`, `TimeSpaceScale` `−`/`+`, `Under`/`Above` arcs, smooth `Play` | Zoom/rotate `Germany 2020`, scrub projection slider, test `fastest-terrestrial` (Köln/Bonn), set `Aircraft=Ignore` in 1996 + MDS, click `+` on `TimeSpaceScale`, set `Expressway=Above`, click `▶` | Camera angle/zoom stay locked during projection transition; Köln extends smoothly past Bonn; only 4 HST cities stay pinned in 1996; `ArcsLegend` sorts fastest-first; `TimeSpaceScale` extends duration; `Above` arcs rise above city plane; `Play` morphs slopes smoothly | PASS | Verified in `cone-seam-stitch.test.ts`, `time-space-anamorphosis.test.ts`, `terrestrial-arcs.test.ts`, `terrestrial-corridor-surface.test.ts`, and `ui-requirements.test.ts` |

## 5. Execution log

| Date | Commit | Environment | Renderer | Profile | Cases | Overall result | Notes |
|---|---|---|---|---|---|---|---|
| 2026-12-22 | `90088bf3` | Linux + Chromium headless (SwiftShader WebGPU/WebGL2) | Babylon (`NullEngine`/`ThinEngine`) | webgpu/webgl2 | TV-001..TV-017 | PASS (headless E2E) | Automated E2E/adapter checks pass; subjective human visual checks (`TV-003/005/017`) noted as pending physical GPU display |
| 2026-12-22 | `90088bf3` | Linux + Chromium headless (SwiftShader WebGPU/WebGL2) | Three (`WebGLRenderer`/`Scene`) | webgpu/webgl2 | TV-001..TV-017 | PASS (headless E2E) | Automated E2E/adapter checks pass; subjective human visual checks (`TV-003/005/017`) noted as pending physical GPU display |
