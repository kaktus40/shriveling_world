/**
 * @module src/ui/viewport-tube-packers
 * Tube extrusion and endpoint-sphere geometry packers extracted from
 * `viewport-geometry-packers.ts` to keep every module below 600 lines.
 */

export function appendEndpointSpheres(
  tubeVerts: Float32Array,
  tubeColors: Float32Array,
  tubeIndices: Uint32Array,
  tubeIndexCount: number,
  centerlines: Float32Array,
  pointColors: Float32Array,
  activeCount: number,
  pointsPerCurve: number,
  radialSegments: number,
  radiusMeters: number,
): {
  vertices: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  drawIndexCount: number;
} {
  if (activeCount === 0) {
    return {
      vertices: tubeVerts,
      colors: tubeColors,
      indices: tubeIndices,
      drawIndexCount: tubeIndexCount,
    };
  }
  const slices = Math.max(6, radialSegments);
  const stacks = Math.max(4, Math.round(slices / 2));
  const vertsPerSphere = (stacks + 1) * (slices + 1);
  const trisPerSphere = stacks * slices * 2;

  const seen = new Set<string>();
  const endpoints: {
    x: number;
    y: number;
    z: number;
    r: number;
    g: number;
    b: number;
  }[] = [];
  for (let c = 0; c < activeCount; c += 1) {
    const pStart = c * pointsPerCurve;
    const pEnd = pStart + pointsPerCurve - 1;
    for (const idx of [pStart, pEnd]) {
      const x = centerlines[idx * 4 + 0];
      const y = centerlines[idx * 4 + 1];
      const z = centerlines[idx * 4 + 2];
      const key = `${Math.round(x)}:${Math.round(y)}:${Math.round(z)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      endpoints.push({
        x,
        y,
        z,
        r: pointColors[idx * 3 + 0],
        g: pointColors[idx * 3 + 1],
        b: pointColors[idx * 3 + 2],
      });
    }
  }

  const baseVertOffset = tubeVerts.length / 3;
  const totalVerts = baseVertOffset + endpoints.length * vertsPerSphere;
  const outVerts = new Float32Array(totalVerts * 3);
  const outColors = new Float32Array(totalVerts * 3);
  outVerts.set(tubeVerts, 0);
  outColors.set(tubeColors, 0);

  const sphereIndexCount = endpoints.length * trisPerSphere * 3;
  const outIndices = new Uint32Array(tubeIndexCount + sphereIndexCount);
  outIndices.set(tubeIndices.subarray(0, tubeIndexCount), 0);

  let vCursor = baseVertOffset;
  let iCursor = tubeIndexCount;
  for (const ep of endpoints) {
    const sphereBase = vCursor;
    for (let st = 0; st <= stacks; st += 1) {
      const phi = (st / stacks) * Math.PI;
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);
      for (let sl = 0; sl <= slices; sl += 1) {
        const theta = (sl / slices) * Math.PI * 2;
        const nx = sinPhi * Math.cos(theta);
        const ny = cosPhi;
        const nz = sinPhi * Math.sin(theta);
        outVerts[vCursor * 3 + 0] = ep.x + nx * radiusMeters;
        outVerts[vCursor * 3 + 1] = ep.y + ny * radiusMeters;
        outVerts[vCursor * 3 + 2] = ep.z + nz * radiusMeters;
        outColors[vCursor * 3 + 0] = ep.r;
        outColors[vCursor * 3 + 1] = ep.g;
        outColors[vCursor * 3 + 2] = ep.b;
        vCursor += 1;
      }
    }
    for (let st = 0; st < stacks; st += 1) {
      for (let sl = 0; sl < slices; sl += 1) {
        const a = sphereBase + st * (slices + 1) + sl;
        const b = a + slices + 1;
        outIndices[iCursor++] = a;
        outIndices[iCursor++] = b;
        outIndices[iCursor++] = a + 1;
        outIndices[iCursor++] = b;
        outIndices[iCursor++] = b + 1;
        outIndices[iCursor++] = a + 1;
      }
    }
  }

  return {
    vertices: outVerts,
    colors: outColors,
    indices: outIndices,
    drawIndexCount: iCursor,
  };
}

export function packTubeFromCenterlines(
  centerlines: Float32Array,
  pointColors: Float32Array,
  activeCount: number,
  pointsPerCurve: number,
  radialSegments: number,
  radiusMeters: number,
): { vertices: Float32Array; colors: Float32Array } {
  const rad = Math.max(3, radialSegments);
  const outVerts = new Float32Array(activeCount * pointsPerCurve * rad * 3);
  const outColors = new Float32Array(activeCount * pointsPerCurve * rad * 3);
  for (let c = 0; c < activeCount; c += 1) {
    const pBase = c * pointsPerCurve;
    for (let s = 0; s < pointsPerCurve; s += 1) {
      const cur = (pBase + s) * 4;
      const px = centerlines[cur + 0];
      const py = centerlines[cur + 1];
      const pz = centerlines[cur + 2];

      const prevIdx = s > 0 ? pBase + s - 1 : pBase + s;
      const nextIdx = s < pointsPerCurve - 1 ? pBase + s + 1 : pBase + s;
      let tx = centerlines[nextIdx * 4 + 0] - centerlines[prevIdx * 4 + 0];
      let ty = centerlines[nextIdx * 4 + 1] - centerlines[prevIdx * 4 + 1];
      let tz = centerlines[nextIdx * 4 + 2] - centerlines[prevIdx * 4 + 2];
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;

      let sx = ty * pz - tz * py;
      let sy = tz * px - tx * pz;
      let sz = tx * py - ty * px;
      let sLen = Math.hypot(sx, sy, sz);
      if (sLen < 1e-6) {
        const ax = Math.abs(tx) < 0.9 ? 1 : 0;
        const ay = Math.abs(tx) < 0.9 ? 0 : 1;
        sx = -tz * ay;
        sy = tz * ax;
        sz = tx * ay - ty * ax;
        sLen = Math.hypot(sx, sy, sz) || 1;
      }
      sx /= sLen;
      sy /= sLen;
      sz /= sLen;

      const bx = ty * sz - tz * sy;
      const by = tz * sx - tx * sz;
      const bz = tx * sy - ty * sx;

      const cSrc = (pBase + s) * 3;
      const cr = pointColors[cSrc + 0];
      const cg = pointColors[cSrc + 1];
      const cb = pointColors[cSrc + 2];

      const ringBase = (pBase + s) * rad;
      for (let r = 0; r < rad; r += 1) {
        const phi = (r * Math.PI * 2) / rad;
        const cPhi = Math.cos(phi) * radiusMeters;
        const sPhi = Math.sin(phi) * radiusMeters;
        const dst = (ringBase + r) * 3;
        outVerts[dst + 0] = px + sx * cPhi + bx * sPhi;
        outVerts[dst + 1] = py + sy * cPhi + by * sPhi;
        outVerts[dst + 2] = pz + sz * cPhi + bz * sPhi;
        outColors[dst + 0] = cr;
        outColors[dst + 1] = cg;
        outColors[dst + 2] = cb;
      }
    }
  }
  return { vertices: outVerts, colors: outColors };
}
