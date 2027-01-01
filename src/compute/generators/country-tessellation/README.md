# `country-tessellation`

Generates interior grid points and triangulated surface meshes inside country polygons.

## Objective
Provide a smooth, curved 3D country surface that bends accurately across all 7 cartographic projections.

## Inputs (Plain Language)
`contourNVectors` and interior point spacing (`countryInteriorPointSpacing`).

## Transformation & Logic
Samples interior points on the sphere inside each polygon, then triangulates boundary + interior vertices (`countryMeshTopology`).

## Outputs & Limitations
`countryMeshTopology`. Limitation: coarse spacing can slightly smooth sharp coastal peninsulas.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="40,80 65,35 120,30 140,68 95,95" fill="rgba(16,185,129,0.18)" stroke="#10b981" stroke-width="1.8"/>
  <line x1="65" y1="35" x2="95" y2="95" stroke="#10b981" stroke-opacity="0.45"/>
  <line x1="120" y1="30" x2="40" y2="80" stroke="#10b981" stroke-opacity="0.45"/>
  <circle cx="88" cy="60" r="3" fill="#facc15"/>
  <text x="165" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Country Tessellation</text>
  <text x="165" y="72" fill="#94a3b8" font-size="10">Interior grid + surface triangles</text>
</svg>
