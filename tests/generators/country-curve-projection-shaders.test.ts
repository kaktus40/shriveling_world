/**
 * @module tests/generators/country-curve-projection-shaders
 * RED/GREEN verification that country-projection, curve-projection, and
 * cone-projection WGSL/GLSL shaders implement all 7 canonical PROJECTION_IDS.
 */

import { describe, expect, it } from "vitest";
import coneProjFrag from "../../src/compute/generators/cone-projection/shaders/webgl2.frag?raw";
import countryProjFrag from "../../src/compute/generators/country-projection/shaders/webgl2.frag?raw";
import countryProjWgsl from "../../src/compute/generators/country-projection/shaders/webgpu.wgsl?raw";
import curveProjFrag from "../../src/compute/generators/curve-projection/shaders/webgl2.frag?raw";
import curveProjWgsl from "../../src/compute/generators/curve-projection/shaders/webgpu.wgsl?raw";

describe("REQ-GEN: All 7 PROJECTION_IDS covered in WGSL and WebGL2 projection shaders", () => {
  it("country-projection WGSL and GLSL implement modes 1..6", () => {
    for (let k = 1; k <= 6; k += 1) {
      expect(countryProjWgsl).toContain(`mode == ${k}u`);
      expect(countryProjFrag).toContain(`mode == ${k}`);
    }
  });

  it("curve-projection WGSL and GLSL implement kinds 1..6", () => {
    for (let k = 1; k <= 6; k += 1) {
      expect(curveProjWgsl).toContain(`kind == ${k}u`);
      expect(curveProjFrag).toContain(`kind == ${k}`);
    }
  });

  it("cone-projection GLSL implements kinds 1..6", () => {
    for (let k = 1; k <= 6; k += 1) {
      expect(coneProjFrag).toContain(`kind == ${k}`);
    }
  });
});
