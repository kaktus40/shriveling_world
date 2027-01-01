# `static-city-matrices`

Builds local 3D North-East-Down (NED) to Earth-Centered Earth-Fixed (ECEF) coordinate frames for each city.

## Objective
Provide an exact spherical tangent basis (North, East, Down, Position) at every city so all downstream cone, arc, and border calculations operate in meters on the globe.

## Inputs (Plain Language)
City geographic coordinates (`cityLonLatRadians`) and Earth radius (`earthRadius`).

## Transformation & Logic
For each city $(\lambda, \varphi)$, computes the unit radial normal, local North and East tangent vectors, and the 3D surface position on a sphere of radius $R = 6\,371\,000\text{ m}$, packed into a 4×4 Float64 matrix.

## Outputs & Limitations
`cityNedToEcef` (`Float64Array`, 16 values per city). Limitation: assumes a spherical Earth model (no ellipsoidal flattening).

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <circle cx="100" cy="68" r="38" fill="none" stroke="#38bdf8" stroke-width="1.5"/>
  <circle cx="100" cy="68" r="3" fill="#facc15"/>
  <line x1="100" y1="68" x2="100" y2="38" stroke="#22c55e" stroke-width="2"/>
  <line x1="100" y1="68" x2="132" y2="68" stroke="#f97316" stroke-width="2"/>
  <text x="104" y="42" fill="#22c55e" font-size="10">N</text>
  <text x="128" y="63" fill="#f97316" font-size="10">E</text>
  <text x="165" y="54" fill="#e2e8f0" font-size="12" font-weight="bold">NED -> ECEF Frames</text>
  <text x="165" y="74" fill="#94a3b8" font-size="10">Per-city spherical tangent basis</text>
</svg>
