# `edge-transport-atlas`

Splits network links into aerial curve edges and CSR-indexed terrestrial edges per city.

## Objective
Organize raw origin-destination transport links into cache-friendly static arrays for fast yearly filtering.

## Inputs (Plain Language)
Prepared network links (`preparedData`), `cityNedToEcef`, and `modeTerrestrialFlags`.

## Transformation & Logic
Separates non-terrestrial (aerial) links from terrestrial links, computes great-circle angles $\theta$, and packs terrestrial edges in Compressed Sparse Row (CSR) order per city.

## Outputs & Limitations
`edgeAtlasStatic`, `edgeRangesByCity`, and `curveEdgesStatic`. Limitation: static topology fixed at dataset load time.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <path d="M 32 88 Q 92 22 152 88" fill="none" stroke="#a855f7" stroke-width="2.4"/>
  <circle cx="32" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="152" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="92" cy="55" r="2.5" fill="#38bdf8"/>
  <text x="172" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Transport Edge Atlas</text>
  <text x="172" y="72" fill="#94a3b8" font-size="10">Aerial vs CSR terrestrial links</text>
</svg>
