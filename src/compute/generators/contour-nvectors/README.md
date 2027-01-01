# `contour-nvectors`

Converts GeoJSON country boundaries into simplified spherical N-vector edge chains.

## Objective
Prepare country polygons in 3D unit-vector form for fast spherical raycasting and interior tessellation.

## Inputs (Plain Language)
Raw `geojsonContours` and simplification tolerance (`maxSegmentRad`).

## Transformation & Logic
Opens closed GeoJSON rings, removes micro-segments, densifies long edges along great circles, and packs boundary segments as unit 3D N-vectors.

## Outputs & Limitations
`contourNVectors`. Limitation: holes/inner rings are simplified according to `maxSegmentRad`.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="40,80 65,35 120,30 140,68 95,95" fill="rgba(16,185,129,0.18)" stroke="#10b981" stroke-width="1.8"/>
  <line x1="65" y1="35" x2="95" y2="95" stroke="#10b981" stroke-opacity="0.45"/>
  <line x1="120" y1="30" x2="40" y2="80" stroke="#10b981" stroke-opacity="0.45"/>
  <circle cx="88" cy="60" r="3" fill="#facc15"/>
  <text x="165" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Contour N-Vectors</text>
  <text x="165" y="72" fill="#94a3b8" font-size="10">Densified spherical polygon edges</text>
</svg>
