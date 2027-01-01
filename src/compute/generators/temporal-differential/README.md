# `temporal-differential`

Computes travel-time differences $\Delta T = T(y_2) - T(y_1)$ between two years and detects tunnel-effect cities.

## Objective
Quantify accessibility gains/losses across time and highlight cities bypassed by high-speed corridors.

## Inputs (Plain Language)
`preparedData`, `annualGlobals`, `modeSpeedMps`, `edgeAtlasStatic`.

## Transformation & Logic
Evaluates all-pairs shortest travel times at two reference years, computes $\Delta T$, and flags tunnel-effect cities (`detectTunnelEffectCities`).

## Outputs & Limitations
`temporalDeltaMatrix` and `tunnelEffectCityIndexes`. Limitation: CPU summary pass.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <path d="M 32 88 Q 92 22 152 88" fill="none" stroke="#a855f7" stroke-width="2.4"/>
  <circle cx="32" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="152" cy="88" r="3.5" fill="#facc15"/>
  <circle cx="92" cy="55" r="2.5" fill="#38bdf8"/>
  <text x="172" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Temporal Differential ΔT</text>
  <text x="172" y="72" fill="#94a3b8" font-size="10">Accessibility delta & tunnel effect</text>
</svg>
