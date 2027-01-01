# `curve-height-precompute`

Precomputes yearly Bézier apex heights for aerial links from mode speed ratios.

## Objective
Scale aerial arc elevation smoothly over time according to transport speed relative to $S_{\max}(y)$.

## Inputs (Plain Language)
`curveEdgesStatic`, `curveBaseControls`, `annualGlobals`, `modeSpeedMps`, and `preparedData`.

## Transformation & Logic
Evaluates each aerial edge's speed at each year in `[firstYear, lastYear]` and computes its vertical Bézier control height above the sphere.

## Outputs & Limitations
`curveHeightByEdgeYear` (`Float32Array`). Limitation: assumes symmetric quadratic/cubic arc profile per edge.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <path d="M 32 88 Q 92 22 152 88" fill="none" stroke="#a855f7" stroke-width="2.4"/>
  <circle cx="32" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="152" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="92" cy="55" r="2.5" fill="#38bdf8"/>
  <text x="172" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Curve Height Table</text>
  <text x="172" y="72" fill="#94a3b8" font-size="10">Yearly aerial arc apex elevation</text>
</svg>
