# `cone-intersections-o7`

Fast O(7)-neighborhood GPU/CPU solver computing cone-to-cone intersection distances along each ray.

## Objective
Accelerate cone clipping by testing only the `kSelectedNeighbor` spatial neighbors instead of all cities.

## Inputs (Plain Language)
`cityNedToEcef`, `rawConeRimEcef`, `knnSelectedBySector`, and `ignoreSteeperEngulfed`.

## Transformation & Logic
Dispatches a WebGPU compute / WebGL2 fragment shader (with CPU fallback) that solves exact 3D cone-ray intersections against the K selected neighbors. In `fastest-terrestrial` mode, skips flat/engulfed cones cleanly.

## Outputs & Limitations
`tConesMeters` (`Float32Array`). Limitation: distant cities outside the K-neighbor pool are not tested (compare with `cone-intersections-exhaustive`).

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="85,28 38,94 132,94" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.8"/>
  <circle cx="85" cy="28" r="3" fill="#facc15"/>
  <line x1="85" y1="28" x2="85" y2="94" stroke="#64748b" stroke-dasharray="3 3"/>
  <text x="100" y="64" fill="#fcd34d" font-size="10">α(θ)</text>
  <text x="155" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">O(7) Cone Intersections</text>
  <text x="155" y="72" fill="#94a3b8" font-size="10">Fast K-neighbor GPU ray solver</text>
</svg>
