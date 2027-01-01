# `cone-topology`

Builds the static triangle fan index buffer for `(cityCount × azimuthSampleCount)` cones.

## Objective
Provide a reusable GPU/scene index buffer connecting each city apex to its azimuthal rim ring.

## Inputs (Plain Language)
`cityCount` and `azimuthSampleCount` (`coneFacetCount`).

## Transformation & Logic
Emits `(apex, rim[i], rim[(i+1)%N])` triangles for every city and azimuth step.

## Outputs & Limitations
`coneIndexBuffer` (`Uint32Array`). Limitation: assumes a uniform radial fan topology per city.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="85,28 38,94 132,94" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.8"/>
  <circle cx="85" cy="28" r="3" fill="#facc15"/>
  <line x1="85" y1="28" x2="85" y2="94" stroke="#64748b" stroke-dasharray="3 3"/>
  <text x="100" y="64" fill="#fcd34d" font-size="10">α(θ)</text>
  <text x="155" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Cone Fan Topology</text>
  <text x="155" y="72" fill="#94a3b8" font-size="10">Triangle index buffer (N facets)</text>
</svg>
