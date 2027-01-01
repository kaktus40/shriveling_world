# `cone-fast-subclip`

Clips fast-cone rim segments buried beneath slower neighbor cones while preserving engulfed bypasses.

## Objective
Eliminate visual Z-fighting artifacts at mode boundaries (e.g. Dresden/Berlin) without breaking engulfed fast-cone extensions (e.g. Köln/Bonn).

## Inputs (Plain Language)
`cityNedToEcef`, `coneAlphaByRay`, `coneFinalEcef`, and `knnSelectedBySector`.

## Transformation & Logic
Runs a WebGPU/WebGL2 pass checking whether each rim point lies beneath a slower neighbor cone footprint and pulls it back to the true visible boundary.

## Outputs & Limitations
`coneSubclippedEcef`. Limitation: only active in `fastest-terrestrial` / subclipped modes.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="85,28 38,94 132,94" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.8"/>
  <circle cx="85" cy="28" r="3" fill="#facc15"/>
  <line x1="85" y1="28" x2="85" y2="94" stroke="#64748b" stroke-dasharray="3 3"/>
  <text x="100" y="64" fill="#fcd34d" font-size="10">α(θ)</text>
  <text x="155" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Fast-Cone Subclip</text>
  <text x="155" y="72" fill="#94a3b8" font-size="10">Removes buried fast-cone artifacts</text>
</svg>
