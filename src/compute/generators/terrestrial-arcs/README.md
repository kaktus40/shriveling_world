# `terrestrial-arcs`

Generates smooth or 1-midpoint broken 3D arcs along terrestrial transport links.

## Objective
Align terrestrial mode arcs accurately with cone surfaces (including exact 1-midpoint broken geometry for HST/expressways without sinking below cones).

## Inputs (Plain Language)
`edgeAtlasStatic`, `cityNedToEcef`, `annualGlobals`, `modeSpeedMps`, `modeCurveShapes`, `modeArcElevations`.

## Transformation & Logic
Filters active terrestrial links for the current year; builds either smooth arcs or broken 2-segment arcs meeting at the exact GTS midpoint slope, with optional `under`/`above` elevation.

## Outputs & Limitations
`terrestrialArcCenterlines` and `terrestrialArcModes`. Limitation: ignored modes are omitted.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <path d="M 32 88 Q 92 22 152 88" fill="none" stroke="#a855f7" stroke-width="2.4"/>
  <circle cx="32" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="152" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="92" cy="55" r="2.5" fill="#38bdf8"/>
  <text x="172" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Terrestrial Arcs</text>
  <text x="172" y="72" fill="#94a3b8" font-size="10">Smooth & 1-midpoint broken paths</text>
</svg>
