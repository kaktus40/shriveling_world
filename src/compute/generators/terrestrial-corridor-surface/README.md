# `terrestrial-corridor-surface`

Builds 3D Saddle surfaces (`smooth`, `ogive`, `angular`, `far-cone`) and cone-occlusion masks along fast terrestrial corridors.

## Objective
Represent fast terrestrial corridors (e.g. HST) as continuous folded/curved GTS saddle surfaces connecting cities, while masking occluded cone portions underneath.

## Inputs (Plain Language)
`edgeAtlasStatic`, `cityNedToEcef`, `annualGlobals`, `modeSpeedMps`, `corridorProfileMode`, `saddleWidthKm`.

## Transformation & Logic
Sweeps aligned edge profiles between connected cities according to the chosen `Saddle Profile` and computes `coneSaddleOcclusionMask` so transparent cones never double-blend over saddles.

## Outputs & Limitations
`corridorMeshVertices`, `corridorMeshIndices`, `coneSaddleOcclusionMask`. Limitation: only active when `coneShapeMode === 'deformed'` (Saddles).

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <line x1="28" y1="38" x2="82" y2="38" stroke="#f59e0b" stroke-width="2.2"/>
  <polyline points="82,38 110,72 138,38 164,92" fill="none" stroke="#38bdf8" stroke-width="2"/>
  <circle cx="55" cy="38" r="3" fill="#facc15"/>
  <circle cx="138" cy="38" r="3" fill="#facc15"/>
  <text x="28" y="28" fill="#fcd34d" font-size="9">Flat HST (0°)</text>
  <text x="115" y="28" fill="#7dd3fc" font-size="9">Steep Neighbor</text>
  <text x="180" y="54" fill="#e2e8f0" font-size="12" font-weight="bold">Corridor Saddles</text>
  <text x="180" y="74" fill="#94a3b8" font-size="10">4 profiles + cone occlusion mask</text>
</svg>
