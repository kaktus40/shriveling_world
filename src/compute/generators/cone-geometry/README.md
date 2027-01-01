# `cone-geometry`

Clamps cone rims against `tConesMeters` and `tPaysRadians` to produce the clipped 3D cone surface and UVs.

## Objective
Apply the active `coneRestrictionMode` (`raw`, `cones-only`, `countries-only`, `countries-and-cones`) on GPU/CPU.

## Inputs (Plain Language)
`cityNedToEcef`, `rawConeRimEcef`, `coneAlphaByRay`, `tConesMeters`, `tPaysRadians`.

## Transformation & Logic
Takes the minimum valid distance along each ray according to the restriction mode and computes clipped ECEF rim vertices plus spherical texture UVs.

## Outputs & Limitations
`coneFinalEcef` and `coneUvs`. Limitation: fast-cone rims buried under slower neighbors are handled downstream by `cone-fast-subclip`.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="85,28 38,94 132,94" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.8"/>
  <circle cx="85" cy="28" r="3" fill="#facc15"/>
  <line x1="85" y1="28" x2="85" y2="94" stroke="#64748b" stroke-dasharray="3 3"/>
  <text x="100" y="64" fill="#fcd34d" font-size="10">α(θ)</text>
  <text x="155" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Cone Geometry Clipping</text>
  <text x="155" y="72" fill="#94a3b8" font-size="10">Min(tCones, tPays) surface clamp</text>
</svg>
