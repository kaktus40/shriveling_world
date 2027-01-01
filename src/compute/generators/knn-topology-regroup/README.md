# `knn-topology-regroup`

Filters the 36-sector KNN pool to match the active `coneSectorCount` and `kSelectedNeighbor`.

## Objective
Adapt the static 36-sector neighbor pool to the user's chosen sector count (divisors of 36) and neighbor limit $K$.

## Inputs (Plain Language)
`knnBasePool`, `coneSectorCount`, and `kSelectedNeighbor`.

## Transformation & Logic
Selects up to `kSelectedNeighbor` nearest neighbors distributed across the requested sectors using spatial round-robin.

## Outputs & Limitations
`knnSelectedBySector` (`Int32Array`). Limitation: `coneSectorCount` must be a divisor of 36.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <circle cx="100" cy="68" r="38" fill="none" stroke="#38bdf8" stroke-width="1.5"/>
  <circle cx="100" cy="68" r="3" fill="#facc15"/>
  <line x1="100" y1="68" x2="100" y2="38" stroke="#22c55e" stroke-width="2"/>
  <line x1="100" y1="68" x2="132" y2="68" stroke="#f97316" stroke-width="2"/>
  <text x="104" y="42" fill="#22c55e" font-size="10">N</text>
  <text x="128" y="63" fill="#f97316" font-size="10">E</text>
  <text x="165" y="54" fill="#e2e8f0" font-size="12" font-weight="bold">KNN Sector Regroup</text>
  <text x="165" y="74" fill="#94a3b8" font-size="10">Active K neighbors by sector</text>
</svg>
