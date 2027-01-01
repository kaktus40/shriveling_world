# `city-contour-index`

Associates each city with its enclosing country contour polygon.

## Objective
Restrict border raycasting to the polygon containing each city so national border clipping is fast and exact.

## Inputs (Plain Language)
`cityLonLatRadians` and `contourNVectors`.

## Transformation & Logic
Performs spherical point-in-polygon winding tests against each contour ring to record the owning contour index (`-1` if outside).

## Outputs & Limitations
`cityContourIndex` (`Int32Array`). Limitation: cities outside all GeoJSON polygons receive `-1` and skip border clipping.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="40,80 65,35 120,30 140,68 95,95" fill="rgba(16,185,129,0.18)" stroke="#10b981" stroke-width="1.8"/>
  <line x1="65" y1="35" x2="95" y2="95" stroke="#10b981" stroke-opacity="0.45"/>
  <line x1="120" y1="30" x2="40" y2="80" stroke="#10b981" stroke-opacity="0.45"/>
  <circle cx="88" cy="60" r="3" fill="#facc15"/>
  <text x="165" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">City Contour Index</text>
  <text x="165" y="72" fill="#94a3b8" font-size="10">Spherical point-in-polygon</text>
</svg>
