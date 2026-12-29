/**
 * @module src/ui/glb-exporter
 * Binary glTF 2.0 (`.glb`) exporter for Blender and 3D DCC tools:
 * emits named mesh nodes (`countries`, `cones`, `curvesShortHaul`, `curvesLongHaul`),
 * PBR materials, binary `Float32` positions/UVs, and `Uint32` indices.
 */

import type { ProjectionConfig } from "../contracts/index.js";
import {
  projectEcefToScene,
  projectLonLatHToScene,
  type SceneExportInput,
  splitCurveHaulIndices,
} from "./export-geometry.js";

interface GlbBufferView {
  buffer: number;
  byteOffset: number;
  byteLength: number;
  target: number;
}

interface GlbAccessor {
  bufferView: number;
  componentType: number;
  count: number;
  type: "SCALAR" | "VEC2" | "VEC3";
  min?: number[];
  max?: number[];
}

interface GlbMesh {
  name: string;
  primitives: {
    attributes: { POSITION: number; TEXCOORD_0?: number };
    indices: number;
    material: number;
    mode: number;
  }[];
}

function align4(n: number): number {
  return (n + 3) & ~3;
}

function computeVec3Bounds(pos: Float32Array): {
  min: [number, number, number];
  max: [number, number, number];
} {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const x = pos[i];
    const y = pos[i + 1];
    const z = pos[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

function buildProjectedPositions(
  vertices: Float32Array,
  isLonLat: boolean,
  projection: ProjectionConfig,
  zCoeff: number,
): Float32Array {
  const vCount = Math.floor(vertices.length / 3);
  const out = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i += 1) {
    const a = vertices[i * 3 + 0];
    const b = vertices[i * 3 + 1];
    const c = vertices[i * 3 + 2];
    const [sx, sy, sz] = isLonLat
      ? projectLonLatHToScene(a, b, c, projection, zCoeff)
      : projectEcefToScene(a, b, c, projection, zCoeff);
    out[i * 3 + 0] = sx;
    out[i * 3 + 1] = sy;
    out[i * 3 + 2] = sz;
  }
  return out;
}

function buildCurveLineData(
  curveIndices: number[],
  pointsPerCurve: number,
  vertices: Float32Array,
  projection: ProjectionConfig,
  zCoeff: number,
): { positions: Float32Array; indices: Uint32Array } {
  const segsPerCurve = Math.max(0, pointsPerCurve - 1);
  const positions = new Float32Array(curveIndices.length * pointsPerCurve * 3);
  const indices = new Uint32Array(curveIndices.length * segsPerCurve * 2);
  let vCursor = 0;
  let iCursor = 0;
  for (const c of curveIndices) {
    const baseV = vCursor;
    for (let s = 0; s < pointsPerCurve; s += 1) {
      const idx = (c * pointsPerCurve + s) * 3;
      const [sx, sy, sz] = projectEcefToScene(
        vertices[idx + 0],
        vertices[idx + 1],
        vertices[idx + 2],
        projection,
        zCoeff,
      );
      positions[vCursor * 3 + 0] = sx;
      positions[vCursor * 3 + 1] = sy;
      positions[vCursor * 3 + 2] = sz;
      vCursor += 1;
    }
    for (let s = 0; s < segsPerCurve; s += 1) {
      indices[iCursor++] = baseV + s;
      indices[iCursor++] = baseV + s + 1;
    }
  }
  return { positions, indices };
}

/**
 * Exports the active scene to a binary glTF 2.0 (`.glb`) buffer ready for Blender import.
 *
 * @param input - Active projection, `zCoeff`, and prepared scene layers (`countries`, `cones`, `curves`).
 * @returns Binary `.glb` buffer (`glTF` 2.0 header + `JSON` chunk + `BIN` chunk).
 *
 * @remarks
 * - Named mesh nodes: `cones`, `countries` (if `includeCountries`), `curvesShortHaul` (`< 2000 km`), `curvesLongHaul` (`>= 2000 km`).
 * - Uses Y-up right-handed meter coordinates `(X, Z, -Y)` matching Blender's glTF 2.0 importer.
 * - `zCoeff` scales depth/height only on 2D projections and is ignored in `globe` mode.
 */
export function exportSceneToGlb(input: SceneExportInput): Uint8Array {
  const bufferViews: GlbBufferView[] = [];
  const accessors: GlbAccessor[] = [];
  const meshes: GlbMesh[] = [];
  const nodes: { name: string; mesh: number }[] = [];
  const materials = [
    {
      name: "countries_mat",
      pbrMetallicRoughness: {
        baseColorFactor: [0.39, 0.45, 0.55, 1],
        metallicFactor: 0,
        roughnessFactor: 0.9,
      },
      doubleSided: true,
    },
    {
      name: "cones_mat",
      pbrMetallicRoughness: {
        baseColorFactor: [0.96, 0.62, 0.04, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.6,
      },
      doubleSided: true,
    },
    {
      name: "curves_short_mat",
      pbrMetallicRoughness: {
        baseColorFactor: [0.22, 0.74, 0.97, 1],
        metallicFactor: 0,
        roughnessFactor: 0.5,
      },
    },
    {
      name: "curves_long_mat",
      pbrMetallicRoughness: {
        baseColorFactor: [0.13, 0.83, 0.93, 1],
        metallicFactor: 0,
        roughnessFactor: 0.5,
      },
    },
  ];

  const binChunks: Uint8Array[] = [];
  let binOffset = 0;

  const pushTypedArray = (arr: Float32Array | Uint32Array, target: number) => {
    const raw = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const viewIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: binOffset,
      byteLength: raw.byteLength,
      target,
    });
    binChunks.push(raw);
    binOffset += raw.byteLength;
    return viewIndex;
  };

  const addPrimitiveMesh = (
    name: string,
    positions: Float32Array,
    indices: Uint32Array,
    uvs: Float32Array | null,
    materialIndex: number,
    mode: number,
  ) => {
    if (positions.length === 0 || indices.length === 0) return;
    const posView = pushTypedArray(positions, 34962); // ARRAY_BUFFER
    const bounds = computeVec3Bounds(positions);
    const posAcc = accessors.length;
    accessors.push({
      bufferView: posView,
      componentType: 5126, // FLOAT
      count: positions.length / 3,
      type: "VEC3",
      min: bounds.min,
      max: bounds.max,
    });

    const attributes: { POSITION: number; TEXCOORD_0?: number } = {
      POSITION: posAcc,
    };
    if (uvs && uvs.length >= (positions.length / 3) * 2) {
      const uvView = pushTypedArray(uvs, 34962);
      const uvAcc = accessors.length;
      accessors.push({
        bufferView: uvView,
        componentType: 5126,
        count: positions.length / 3,
        type: "VEC2",
      });
      attributes.TEXCOORD_0 = uvAcc;
    }

    const idxView = pushTypedArray(indices, 34963); // ELEMENT_ARRAY_BUFFER
    const idxAcc = accessors.length;
    accessors.push({
      bufferView: idxView,
      componentType: 5125, // UNSIGNED_INT
      count: indices.length,
      type: "SCALAR",
    });

    const meshIndex = meshes.length;
    meshes.push({
      name,
      primitives: [
        {
          attributes,
          indices: idxAcc,
          material: materialIndex,
          mode,
        },
      ],
    });
    nodes.push({ name, mesh: meshIndex });
  };

  if (input.cones && input.cones.vertices.length > 0) {
    const pos = buildProjectedPositions(
      input.cones.vertices,
      false,
      input.projection,
      input.zCoeff,
    );
    addPrimitiveMesh("cones", pos, input.cones.indices, input.cones.uvs, 1, 4);
  }

  if (
    input.includeCountries &&
    input.countries &&
    input.countries.vertices.length > 0
  ) {
    const pos = buildProjectedPositions(
      input.countries.vertices,
      true,
      input.projection,
      input.zCoeff,
    );
    addPrimitiveMesh(
      "countries",
      pos,
      input.countries.indices,
      input.countries.uvs,
      0,
      4,
    );
  }

  if (input.saddles && input.saddles.vertices.length > 0) {
    const pos = buildProjectedPositions(
      input.saddles.vertices,
      false,
      input.projection,
      input.zCoeff,
    );
    addPrimitiveMesh("saddles", pos, input.saddles.indices, null, 1, 4);
  }

  if (input.curves && input.curves.activeCurveCount > 0) {
    const { shortIndices, longIndices } = splitCurveHaulIndices(input.curves);
    if (shortIndices.length > 0) {
      const shortData = buildCurveLineData(
        shortIndices,
        input.curves.pointsPerCurve,
        input.curves.vertices,
        input.projection,
        input.zCoeff,
      );
      addPrimitiveMesh(
        "curvesShortHaul",
        shortData.positions,
        shortData.indices,
        null,
        2,
        1,
      );
    }
    if (longIndices.length > 0) {
      const longData = buildCurveLineData(
        longIndices,
        input.curves.pointsPerCurve,
        input.curves.vertices,
        input.projection,
        input.zCoeff,
      );
      addPrimitiveMesh(
        "curvesLongHaul",
        longData.positions,
        longData.indices,
        null,
        3,
        1,
      );
    }
  }

  const gltf = {
    asset: { version: "2.0", generator: "Shriveling World" },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binOffset }],
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPaddedLen = align4(jsonBytes.byteLength);
  const binPaddedLen = align4(binOffset);
  const totalLen =
    12 + 8 + jsonPaddedLen + (binPaddedLen > 0 ? 8 + binPaddedLen : 0);

  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLen, true);

  let cursor = 12;
  dv.setUint32(cursor, jsonPaddedLen, true);
  dv.setUint32(cursor + 4, 0x4e4f534a, true); // "JSON"
  cursor += 8;
  out.set(jsonBytes, cursor);
  for (let i = jsonBytes.byteLength; i < jsonPaddedLen; i += 1) {
    out[cursor + i] = 0x20;
  }
  cursor += jsonPaddedLen;

  if (binPaddedLen > 0) {
    dv.setUint32(cursor, binPaddedLen, true);
    dv.setUint32(cursor + 4, 0x004e4942, true); // "BIN\0"
    cursor += 8;
    for (const chunk of binChunks) {
      out.set(chunk, cursor);
      cursor += chunk.byteLength;
    }
  }

  return out;
}
