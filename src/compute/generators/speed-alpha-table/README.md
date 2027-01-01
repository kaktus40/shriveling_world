# `speed-alpha-table`

Interpolates annual transport speeds (`SMax`, `SRoad`) and derives the cone slope angle $\alpha_m(y)$ for each mode and year.

## Objective
Translate historical transport speed series into normalized cone slopes $\alpha_m(y) = \arccos(v_m / v_{\max})$ that preserve Geographical Time-Space (GTS) proportions.

## Inputs (Plain Language)
Prepared dataset (`preparedData`) containing mode definitions, speed series, and optional `excludedModeDenseIndexes` (ignored modes).

## Transformation & Logic
Interpolates speeds per year, clamps active terrestrial modes to at least road speed, finds $S_{\max}(y)$ among non-ignored modes, and sets $\alpha = -1$ as sentinel for inactive or ignored modes.

## Outputs & Limitations
`annualGlobals`, `modeSpeedMps`, and `modeAlpha`. Limitation: ignored modes are excluded from $S_{\max}$ and slope calculations.

## Diagram
<svg viewBox="0 0 360 120" width="360" height="120" xmlns="http://www.w3.org/2000/svg">
  <rect width="360" height="120" rx="8" fill="#0f172a"/>
  <polygon points="85,28 38,94 132,94" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.8"/>
  <circle cx="85" cy="28" r="3" fill="#facc15"/>
  <line x1="85" y1="28" x2="85" y2="94" stroke="#64748b" stroke-dasharray="3 3"/>
  <text x="100" y="64" fill="#fcd34d" font-size="10">α(θ)</text>
  <text x="155" y="52" fill="#e2e8f0" font-size="12" font-weight="bold">Speed -> Slope α(y)</text>
  <text x="155" y="72" fill="#94a3b8" font-size="10">arccos(v_mode / S_max) per year</text>
</svg>
