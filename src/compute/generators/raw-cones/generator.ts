/**
 * @module src/compute/generators/raw-cones/generator
 * CPU/oracle implementation for `raw-cones` (`REQ-GEN-014`):
 * circular azimuth scan on `edgeAtlasStatic` for the active year,
 * attenuation road clamping with smoothstep interpolation, and NED->ECEF rim.
 */

/** Input payload for `computeRawCones`. */
export interface RawConesInput {
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly annualGlobals: Float32Array;
  readonly modeAlpha: Float32Array;
  readonly modeCount: number;
  readonly yearIndex: number;
  readonly year: number;
  readonly edgeRangesByCity: Uint32Array;
  readonly terrestrialModeDenseIndexes: Uint32Array;
  readonly terrestrialYearBegin: Int32Array;
  readonly terrestrialYearEnd: Int32Array;
  readonly terrestrialAzimuthRadians: Float32Array;
  readonly coneLengthMeters: number;
  readonly attenuationRadians: number;
  readonly azimuthSampleCount: number;
  readonly coneShapeMode?: "deformed" | "road-only" | "fastest-terrestrial";
}

/** Output of `computeRawCones`. */
export interface RawConesResult {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly rawConeRimEcef: Float32Array;
  readonly coneAlphaByRay: Float32Array;
  readonly coneModeIndexByRay: Uint8Array;
}

const TWO_PI = Math.PI * 2;

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Computes raw cone rim positions in ECEF and elevation angles `alpha` per ray.
 */
export function computeRawCones(input: RawConesInput): RawConesResult {
  const N = input.azimuthSampleCount;
  const rawConeRimEcef = new Float32Array(input.cityCount * N * 4);
  const coneAlphaByRay = new Float32Array(input.cityCount * N);
  const coneModeIndexByRay = new Uint8Array(input.cityCount * N);

  const roadAlpha = input.annualGlobals[input.yearIndex * 4 + 2] ?? 0;
  const modeRowOffset = input.yearIndex * input.modeCount;
  const att = Math.max(1e-6, input.attenuationRadians);
  const L = input.coneLengthMeters;

  for (let c = 0; c < input.cityCount; c += 1) {
    const rangeOffset = input.edgeRangesByCity[c * 2 + 0] ?? 0;
    const rangeCount = input.edgeRangesByCity[c * 2 + 1] ?? 0;
    const matBase = c * 16;

    let cityFastestAlpha = roadAlpha;
    let cityFastestMode = 255;
    if (input.coneShapeMode === "fastest-terrestrial") {
      for (let k = 0; k < rangeCount; k += 1) {
        const idx = rangeOffset + k;
        if (
          input.year < input.terrestrialYearBegin[idx] ||
          input.year > input.terrestrialYearEnd[idx]
        ) {
          continue;
        }
        const mIdx = input.terrestrialModeDenseIndexes[idx];
        const edgeAlpha = input.modeAlpha[modeRowOffset + mIdx];
        if (
          edgeAlpha !== undefined &&
          edgeAlpha >= 0 &&
          edgeAlpha < cityFastestAlpha
        ) {
          cityFastestAlpha = edgeAlpha;
          cityFastestMode = mIdx;
        }
      }
    }

    for (let r = 0; r < N; r += 1) {
      const theta = (r * TWO_PI) / N;

      let distInf = Number.POSITIVE_INFINITY;
      let alphaInf = roadAlpha;
      let modeInf = 255;
      let distSup = Number.POSITIVE_INFINITY;
      let alphaSup = roadAlpha;
      let modeSup = 255;

      if (
        input.coneShapeMode === undefined ||
        input.coneShapeMode === "deformed"
      ) {
        for (let k = 0; k < rangeCount; k += 1) {
          const idx = rangeOffset + k;
          if (
            input.year < input.terrestrialYearBegin[idx] ||
            input.year > input.terrestrialYearEnd[idx]
          ) {
            continue;
          }
          const mIdx = input.terrestrialModeDenseIndexes[idx];
          const edgeAlpha = input.modeAlpha[modeRowOffset + mIdx];
          if (edgeAlpha === undefined || edgeAlpha < 0) {
            continue;
          }

          const az = input.terrestrialAzimuthRadians[idx];
          let dBack = theta - az;
          if (dBack < 0) dBack += TWO_PI;
          if (dBack < distInf || (dBack === distInf && edgeAlpha < alphaInf)) {
            distInf = dBack;
            alphaInf = edgeAlpha;
            modeInf = mIdx;
          }

          let dFwd = az - theta;
          if (dFwd < 0) dFwd += TWO_PI;
          if (dFwd < distSup || (dFwd === distSup && edgeAlpha < alphaSup)) {
            distSup = dFwd;
            alphaSup = edgeAlpha;
            modeSup = mIdx;
          }
        }
      }

      let alpha: number;
      let dominantMode = 255;
      if (distInf === 0) {
        alpha = alphaInf;
        dominantMode = modeInf;
      } else if (distSup === 0) {
        alpha = alphaSup;
        dominantMode = modeSup;
      } else if (distInf > att && distSup > att) {
        alpha = roadAlpha;
      } else if (distInf <= att && distSup > att) {
        const tau = distInf / att;
        alpha = alphaInf + smoothstep01(tau) * (roadAlpha - alphaInf);
        dominantMode = tau < 0.5 ? modeInf : 255;
      } else if (distInf > att && distSup <= att) {
        const tau = 1 - distSup / att;
        alpha = roadAlpha + smoothstep01(tau) * (alphaSup - roadAlpha);
        dominantMode = tau > 0.5 ? modeSup : 255;
      } else {
        const span = distInf + distSup;
        const tau = span <= 1e-12 ? 0 : distInf / span;
        alpha = alphaInf + smoothstep01(tau) * (alphaSup - alphaInf);
        dominantMode = tau <= 0.5 ? modeInf : modeSup;
      }
      if (input.coneShapeMode === "fastest-terrestrial") {
        alpha = cityFastestAlpha;
        dominantMode = cityFastestMode;
      }

      const cosA = Math.cos(alpha);
      const sinA = Math.sin(alpha);
      const vx = L * cosA * Math.cos(theta);
      const vy = L * cosA * Math.sin(theta);
      const vz = L * sinA;

      const rx =
        input.cityNedToEcef[matBase + 0] * vx +
        input.cityNedToEcef[matBase + 4] * vy +
        input.cityNedToEcef[matBase + 8] * vz +
        input.cityNedToEcef[matBase + 12];
      const ry =
        input.cityNedToEcef[matBase + 1] * vx +
        input.cityNedToEcef[matBase + 5] * vy +
        input.cityNedToEcef[matBase + 9] * vz +
        input.cityNedToEcef[matBase + 13];
      const rz =
        input.cityNedToEcef[matBase + 2] * vx +
        input.cityNedToEcef[matBase + 6] * vy +
        input.cityNedToEcef[matBase + 10] * vz +
        input.cityNedToEcef[matBase + 14];

      const rayIdx = c * N + r;
      coneAlphaByRay[rayIdx] = alpha;
      coneModeIndexByRay[rayIdx] = dominantMode;
      rawConeRimEcef[rayIdx * 4 + 0] = rx;
      rawConeRimEcef[rayIdx * 4 + 1] = ry;
      rawConeRimEcef[rayIdx * 4 + 2] = rz;
      rawConeRimEcef[rayIdx * 4 + 3] = 1;
    }
  }

  return {
    cityCount: input.cityCount,
    azimuthSampleCount: N,
    rawConeRimEcef,
    coneAlphaByRay,
    coneModeIndexByRay,
  };
}
