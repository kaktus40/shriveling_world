# `curve-topology`

Builds polyline or 3D cylindrical tube index buffers for active curves.

## Objective
Support both thin 1px polylines and thick cylindrical tubes (`arcThickness > 1`) with matching endpoint spheres.

## Inputs (Plain Language)
`curveActiveCount`, `curvePointsPerCurve`, and `arcThickness`.

## Transformation & Logic
Generates line-segment or radial-ring triangle indices matching the configured facet count.

## Outputs & Limitations
`curveIndexBuffer`. Limitation: tube vertex count scales with `arcThickness` facet resolution.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <path d="M 32 88 Q 92 22 152 88" fill="none" stroke="#a855f7" stroke-width="2.4"/>
  <circle cx="32" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="152" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="92" cy="55" r="2.5" fill="#38bdf8"/>
  <text x="172" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Curve Topology</text>
  <text x="172" y="72" fill="#94a3b8" font-size="10">Polyline or cylindrical tube indices</text>
</svg>
