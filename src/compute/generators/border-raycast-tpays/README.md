# `border-raycast-tpays`

Raycasts 360 azimuths per city to measure the spherical distance $t_{\text{pays}}(\theta)$ to the country border.

## Objective
Precompute exact border distances around every city so cones can be cleanly clipped to national boundaries.

## Inputs (Plain Language)
`cityNedToEcef`, `cityContourIndex`, and `contourNVectors`.

## Transformation & Logic
For each city and each 1° azimuth, intersects the great-circle ray with the city's enclosing contour segments to find the minimum positive angle.

## Outputs & Limitations
`tPaysRadians` (`Float32Array`, `360` values per city; `Infinity` if unclipped). Limitation: 1° angular sampling resolution.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="40,80 65,35 120,30 140,68 95,95" fill="rgba(16,185,129,0.18)" stroke="#10b981" stroke-width="1.8"/>
  <line x1="65" y1="35" x2="95" y2="95" stroke="#10b981" stroke-opacity="0.45"/>
  <line x1="120" y1="30" x2="40" y2="80" stroke="#10b981" stroke-opacity="0.45"/>
  <circle cx="88" cy="60" r="3" fill="#facc15"/>
  <text x="165" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Border Raycast tPays</text>
  <text x="165" y="72" fill="#94a3b8" font-size="10">360° angular distance to border</text>
</svg>
