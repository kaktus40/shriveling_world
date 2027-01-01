# `curve-base-controls`

Precomputes spherical midpoint and control vectors for every aerial transport link.

## Objective
Avoid recomputing spherical midpoints on every year or animation step for aerial arcs.

## Inputs (Plain Language)
`curveEdgesStatic` and `cityNedToEcef`.

## Transformation & Logic
Computes the great-circle midpoint direction and chord endpoints between origin and destination cities for each aerial edge.

## Outputs & Limitations
`curveBaseControls` (`Float32Array`, 16 floats per aerial edge). Limitation: only covers edges flagged as non-terrestrial.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <path d="M 32 88 Q 92 22 152 88" fill="none" stroke="#a855f7" stroke-width="2.4"/>
  <circle cx="32" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="152" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="92" cy="55" r="2.5" fill="#38bdf8"/>
  <text x="172" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Curve Base Controls</text>
  <text x="172" y="72" fill="#94a3b8" font-size="10">Static spherical Bézier anchors</text>
</svg>
