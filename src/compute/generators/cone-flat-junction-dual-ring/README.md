# `cone-flat-junction-dual-ring`

Piste B variant: builds a unified `2N+1` dual-ring mesh for seamless flat-to-steep GTS cone transitions.

## Objective
Eliminate seam cracks between flat HST cones and steep neighboring road cones using a single continuous dual-ring triangulation.

## Inputs (Plain Language)
`cityNedToEcef`, `coneAlphaByRay`, `coneModeIndexByRay`, `coneFinalEcef`, `coneUvs`, `knnSelectedBySector`.

## Transformation & Logic
Computes mid-ring ridge and outer-ring rim positions on WebGPU/WebGL2 MRT (with CPU fallback) and packs a unified `2N+1` vertex/index topology.

## Outputs & Limitations
`coneFoldedEcef` and `dualRingTopology`. Limitation: doubles rim vertex count per city compared to single-ring fans.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <line x1="28" y1="38" x2="82" y2="38" stroke="#f59e0b" stroke-width="2.2"/>
  <polyline points="82,38 110,72 138,38 164,92" fill="none" stroke="#38bdf8" stroke-width="2"/>
  <circle cx="55" cy="38" r="3" fill="#facc15"/>
  <circle cx="138" cy="38" r="3" fill="#facc15"/>
  <text x="28" y="28" fill="#fcd34d" font-size="9">Flat HST (0°)</text>
  <text x="115" y="28" fill="#7dd3fc" font-size="9">Steep Neighbor</text>
  <text x="180" y="54" fill="#e2e8f0" font-size="12" font-weight="bold">Dual-Ring (Piste B)</text>
  <text x="180" y="74" fill="#94a3b8" font-size="10">Unified 2N+1 continuous mesh</text>
</svg>
