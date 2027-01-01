# `time-space-anamorphosis`

Global MDS variant: pins `SMax`-connected cities and displaces slower cities on the sphere to preserve GTS travel distances.

## Objective
Transform the geographic map toward an Empirical Time-Space (GTS) anamorphosis (`0%..100%`) while flattening directional cone slopes $\alpha'(i,\theta)$.

## Inputs (Plain Language)
`cityNedToEcef`, `knnBasePool`, `annualGlobals`, `modeAlpha`, `edgeAtlasStatic`, `anamorphosisPercent`.

## Transformation & Logic
Identifies cities connected at $S_{\max}$ (or road floor when aerial is ignored), runs iterative spherical MDS on unpinned cities on GPU/CPU, and updates `anamorphosisCityMatrices`.

## Outputs & Limitations
`anamorphosisCityMatrices` and `anamorphosisDisplacements`. Limitation: requires at least 2 active cities; high percentages can fold sparse peripheries.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <circle cx="100" cy="68" r="38" fill="none" stroke="#38bdf8" stroke-width="1.5"/>
  <circle cx="100" cy="68" r="3" fill="#facc15"/>
  <line x1="100" y1="68" x2="100" y2="38" stroke="#22c55e" stroke-width="2"/>
  <line x1="100" y1="68" x2="132" y2="68" stroke="#f97316" stroke-width="2"/>
  <text x="104" y="42" fill="#22c55e" font-size="10">N</text>
  <text x="128" y="63" fill="#f97316" font-size="10">E</text>
  <text x="165" y="54" fill="#e2e8f0" font-size="12" font-weight="bold">Global MDS Anamorphosis</text>
  <text x="165" y="74" fill="#94a3b8" font-size="10">Spherical MDS preserving GTS lengths</text>
</svg>
