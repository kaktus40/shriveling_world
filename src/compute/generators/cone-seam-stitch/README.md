# `cone-seam-stitch`

Closes small triangular gaps at 3-cone junctions on CPU for watertight cone surfaces.

## Objective
Prevent white background slivers where three neighboring cones meet at slightly offset intersection radii.

## Inputs (Plain Language)
`cityNedToEcef`, `coneFinalEcef`, `coneUvs`, `coneIndexBuffer`, `knnSelectedBySector`, `tPaysRadians`.

## Transformation & Logic
Runs a 2-pass WebGPU compute / WebGL2 GPGPU pipeline (with CPU fallback): Pass 1 evaluates ray intersection winners per `(city, azimuth)`, and Pass 2 binary-searches triple-junction rim vertices where adjacent rays switch target neighbors/borders, then emits bridging triangles into `stitchedConePositionsEcef` and `stitchedConeIndexBuffer`.

## Outputs & Limitations
`stitchedConePositionsEcef` and `stitchedConeIndexBuffer`. Seam vertex assembly on CPU is lightweight once GPU wedge positions are read back.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="85,28 38,94 132,94" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.8"/>
  <circle cx="85" cy="28" r="3" fill="#facc15"/>
  <line x1="85" y1="28" x2="85" y2="94" stroke="#64748b" stroke-dasharray="3 3"/>
  <text x="100" y="64" fill="#fcd34d" font-size="10">α(θ)</text>
  <text x="155" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">3-Cone Seam Stitch</text>
  <text x="155" y="72" fill="#94a3b8" font-size="10">Watertight triple-junction triangles</text>
</svg>
