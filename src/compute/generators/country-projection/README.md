# `country-projection`

Projects `countryExtrudedLonLat` across the 7 supported cartographic projections.

## Objective
Transform country mesh vertices between Spherical 3D and 2D projections (`equirectangular`, `mercator`, `azimuthal`, `winkel`, `robinson`, `gall-peters`).

## Inputs (Plain Language)
`countryExtrudedLonLat` and active projection blend (`projectionStart`, `projectionEnd`, `projectionPercent`).

## Transformation & Logic
Executes the canonical projection shader (WebGPU/WebGL2/CPU) and blends start/end projections smoothly.

## Outputs & Limitations
`countryVertices`. Limitation: high-latitude Mercator clipping near poles.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <circle cx="66" cy="60" r="30" fill="none" stroke="#38bdf8" stroke-width="1.5"/>
  <path d="M 102 60 L 122 60" stroke="#facc15" stroke-width="2"/>
  <polygon points="120,56 128,60 120,64" fill="#facc15"/>
  <rect x="134" y="34" width="48" height="52" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" stroke-width="1.5"/>
  <text x="196" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Country Projection</text>
  <text x="196" y="72" fill="#94a3b8" font-size="10">7-projection GPU/CPU blend</text>
</svg>
