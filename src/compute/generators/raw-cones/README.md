# `raw-cones`

Computes the unclipped 3D cone rim and slope angle per city and azimuth for the selected year and mode.

## Objective
Generate initial 3D cone geometry before neighbor intersection or border clipping, supporting road-only, deformed corridors, and fastest-terrestrial modes.

## Inputs (Plain Language)
`cityNedToEcef`, `annualGlobals`, `modeAlpha`, `edgeAtlasStatic`, `coneLengthMeters`, and `coneShapeMode`.

## Transformation & Logic
Evaluates each city's active terrestrial links (or road floor) along every azimuth ray, computing rim ECEF coordinates, effective slope $\alpha$, and active mode index.

## Outputs & Limitations
`rawConeRimEcef`, `coneAlphaByRay`, `coneModeIndexByRay`. Limitation: does not clip against neighboring cones or country borders.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="85,28 38,94 132,94" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.8"/>
  <circle cx="85" cy="28" r="3" fill="#facc15"/>
  <line x1="85" y1="28" x2="85" y2="94" stroke="#64748b" stroke-dasharray="3 3"/>
  <text x="100" y="64" fill="#fcd34d" font-size="10">α(θ)</text>
  <text x="155" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Raw Unclipped Cones</text>
  <text x="155" y="72" fill="#94a3b8" font-size="10">Per-ray slope & initial 3D rim</text>
</svg>
