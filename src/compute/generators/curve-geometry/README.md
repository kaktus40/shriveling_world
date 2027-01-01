# `curve-geometry`

Evaluates yearly 3D Bézier centerlines for all active aerial transport links.

## Objective
Generate smooth 3D arcs above the globe whose elevation reflects transport speed in the selected year.

## Inputs (Plain Language)
`curveEdgesStatic`, `curveBaseControls`, `curveHeightByEdgeYear`, `cityNedToEcef`, and `year`.

## Transformation & Logic
Interpolates the yearly height for each active aerial edge and samples `curvePointsPerCurve` (`6..64`) points along the spherical Bézier curve.

## Outputs & Limitations
`curveCenterlineEcef` and `curveActiveCount`. Limitation: purely aerial links; terrestrial links are built by `terrestrial-arcs`.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <path d="M 32 88 Q 92 22 152 88" fill="none" stroke="#a855f7" stroke-width="2.4"/>
  <circle cx="32" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="152" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="92" cy="55" r="2.5" fill="#38bdf8"/>
  <text x="172" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Aerial Curve Geometry</text>
  <text x="172" y="72" fill="#94a3b8" font-size="10">Yearly 3D Bézier centerlines</text>
</svg>
