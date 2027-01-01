# `country-extrusion`

Applies vertical radial extrusion to country mesh vertices.

## Objective
Allow users to offset the country base surface below or above the sphere (`countryExtrusion`) for layered readability.

## Inputs (Plain Language)
`countryMeshTopology` and `extrusion` offset in meters.

## Transformation & Logic
Writes `[lonRad, latRad, extrusionMeters, isExtruded]` per country vertex.

## Outputs & Limitations
`countryExtrudedLonLat`. Limitation: uniform radial offset across the country mesh.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="40,80 65,35 120,30 140,68 95,95" fill="rgba(16,185,129,0.18)" stroke="#10b981" stroke-width="1.8"/>
  <line x1="65" y1="35" x2="95" y2="95" stroke="#10b981" stroke-opacity="0.45"/>
  <line x1="120" y1="30" x2="40" y2="80" stroke="#10b981" stroke-opacity="0.45"/>
  <circle cx="88" cy="60" r="3" fill="#facc15"/>
  <text x="165" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Country Extrusion</text>
  <text x="165" y="72" fill="#94a3b8" font-size="10">Radial height offset per vertex</text>
</svg>
