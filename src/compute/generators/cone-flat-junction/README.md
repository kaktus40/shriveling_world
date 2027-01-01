# `cone-flat-junction`

Piste A variant: creates a GTS-compatible V-fold strip connecting flat `0°` HST cones to steep road neighbors.

## Objective
Preserve Geographical Time-Space geodesic lengths at the boundary between a flat HST cone and an adjacent steep road cone without flattening the whole region.

## Inputs (Plain Language)
`cityNedToEcef`, `coneAlphaByRay`, `coneFinalEcef`, and `knnSelectedBySector`.

## Transformation & Logic
Detects flat/steep neighbor pairs, bends the steep cone's inner rim up to altitude `0` at midpoint (`d/4` inflection), and emits `coneFoldedEcef`.

## Outputs & Limitations
`coneFoldedEcef`. Limitation: Piste A uses a separate fold strip rather than a unified dual-ring mesh.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <line x1="28" y1="38" x2="82" y2="38" stroke="#f59e0b" stroke-width="2.2"/>
  <polyline points="82,38 110,72 138,38 164,92" fill="none" stroke="#38bdf8" stroke-width="2"/>
  <circle cx="55" cy="38" r="3" fill="#facc15"/>
  <circle cx="138" cy="38" r="3" fill="#facc15"/>
  <text x="28" y="28" fill="#fcd34d" font-size="9">Flat HST (0°)</text>
  <text x="115" y="28" fill="#7dd3fc" font-size="9">Steep Neighbor</text>
  <text x="180" y="54" fill="#e2e8f0" font-size="12" font-weight="bold">Flat Junction (Piste A)</text>
  <text x="180" y="74" fill="#94a3b8" font-size="10">V-fold strip at flat/steep boundary</text>
</svg>
