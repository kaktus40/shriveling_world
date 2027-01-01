# `cone-length-knn-base`

Builds the 36-sector spatial K-nearest-neighbor pool per city and computes the global cone reference length.

## Objective
Ensure every city has balanced angular neighbor coverage around 360° for fast cone-intersection queries without scanning all cities every frame.

## Inputs (Plain Language)
Per-city 3D coordinate frames (`cityNedToEcef`).

## Transformation & Logic
Computes pairwise spherical distances and azimuths, buckets neighbors into 36 sectors (10° each), and fills `neighborLimit = min(cityCount - 1, 100)` via round-robin selection favoring nearest cities.

## Outputs & Limitations
`knnBasePool` and `coneLengthMeters`. Limitation: capped at 100 neighbors per city; very dense clusters beyond 100 neighbors are truncated.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <circle cx="100" cy="68" r="38" fill="none" stroke="#38bdf8" stroke-width="1.5"/>
  <circle cx="100" cy="68" r="3" fill="#facc15"/>
  <line x1="100" y1="68" x2="100" y2="38" stroke="#22c55e" stroke-width="2"/>
  <line x1="100" y1="68" x2="132" y2="68" stroke="#f97316" stroke-width="2"/>
  <text x="104" y="42" fill="#22c55e" font-size="10">N</text>
  <text x="128" y="63" fill="#f97316" font-size="10">E</text>
  <text x="165" y="54" fill="#e2e8f0" font-size="12" font-weight="bold">36-Sector Spatial KNN</text>
  <text x="165" y="74" fill="#94a3b8" font-size="10">Round-robin angular neighbor pool</text>
</svg>
