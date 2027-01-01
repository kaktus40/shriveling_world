# `cone-intersections-exhaustive`

Exhaustive all-cities intersection oracle computing exact `tConesMeters` across every city pair.

## Objective
Provide a reference ground-truth intersection solver (variant of `cone-intersections`) to verify O(7) accuracy or inspect dense global overlaps.

## Inputs (Plain Language)
`cityNedToEcef`, `rawConeRimEcef`, `coneAlphaByRay`, and `ignoreSteeperEngulfed`.

## Transformation & Logic
Tests every ray of every city against all `cityCount - 1` other cities in $O(C^2 \cdot N)$ time.

## Outputs & Limitations
`tConesMeters` (`Float32Array`). Limitation: quadratic $O(C^2)$ complexity; slower than O(7) on large datasets.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="85,28 38,94 132,94" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.8"/>
  <circle cx="85" cy="28" r="3" fill="#facc15"/>
  <line x1="85" y1="28" x2="85" y2="94" stroke="#64748b" stroke-dasharray="3 3"/>
  <text x="100" y="64" fill="#fcd34d" font-size="10">α(θ)</text>
  <text x="155" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Exhaustive Oracle</text>
  <text x="155" y="72" fill="#94a3b8" font-size="10">All-pairs O(C²) reference solver</text>
</svg>
