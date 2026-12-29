/**
 * @module src/ui/obj-exporter
 * Wavefront OBJ + PKZIP (`scene.zip`) exporter for the active 3D scene
 * (`sceneCones.obj`, `country.obj`, `sceneCurvesShortHaul.obj`, `sceneCurvesLongHaul.obj`),
 * using the active projection/blend and `zCoeff` (ignored in `globe` mode).
 */

import type { ProjectionConfig } from "../contracts/index.js";
import {
  projectEcefToScene,
  projectLonLatHToScene,
  type SceneExportInput,
  splitCurveHaulIndices,
} from "./export-geometry.js";

export type ObjExportInput = SceneExportInput;

function buildMeshObj(
  name: string,
  vertices: Float32Array,
  indices: Uint32Array,
  uvs: Float32Array,
  isLonLat: boolean,
  projection: ProjectionConfig,
  zCoeff: number,
): string {
  const lines: string[] = [`o ${name}`];
  const vCount = Math.floor(vertices.length / 3);
  for (let i = 0; i < vCount; i += 1) {
    const a = vertices[i * 3 + 0];
    const b = vertices[i * 3 + 1];
    const c = vertices[i * 3 + 2];
    const [sx, sy, sz] = isLonLat
      ? projectLonLatHToScene(a, b, c, projection, zCoeff)
      : projectEcefToScene(a, b, c, projection, zCoeff);
    lines.push(`v ${sx.toFixed(2)} ${sy.toFixed(2)} ${sz.toFixed(2)}`);
  }
  const hasUvs = uvs.length >= vCount * 2;
  if (hasUvs) {
    for (let i = 0; i < vCount; i += 1) {
      lines.push(
        `vt ${uvs[i * 2 + 0].toFixed(5)} ${uvs[i * 2 + 1].toFixed(5)}`,
      );
    }
  }
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const i0 = indices[t] + 1;
    const i1 = indices[t + 1] + 1;
    const i2 = indices[t + 2] + 1;
    if (hasUvs) {
      lines.push(`f ${i0}/${i0} ${i1}/${i1} ${i2}/${i2}`);
    } else {
      lines.push(`f ${i0} ${i1} ${i2}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

function buildCurvesObj(
  name: string,
  curveIndices: number[],
  pointsPerCurve: number,
  vertices: Float32Array,
  projection: ProjectionConfig,
  zCoeff: number,
): string {
  const lines: string[] = [`o ${name}`];
  let nextVert = 1;
  for (const c of curveIndices) {
    const segVerts: number[] = [];
    for (let s = 0; s < pointsPerCurve; s += 1) {
      const idx = (c * pointsPerCurve + s) * 3;
      const [sx, sy, sz] = projectEcefToScene(
        vertices[idx + 0],
        vertices[idx + 1],
        vertices[idx + 2],
        projection,
        zCoeff,
      );
      lines.push(`v ${sx.toFixed(2)} ${sy.toFixed(2)} ${sz.toFixed(2)}`);
      segVerts.push(nextVert++);
    }
    lines.push(`l ${segVerts.join(" ")}`);
  }
  return `${lines.join("\n")}\n`;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Packs UTF-8 text files into a standard uncompressed PKZIP archive. */
export function buildZipArchive(
  files: readonly { readonly name: string; readonly content: string }[],
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const crc = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * Generates `sceneCones.obj`, `country.obj`, `sceneCurvesShortHaul.obj`, and
 * `sceneCurvesLongHaul.obj` and packages them into `scene.zip`.
 *
 * @param input - Active projection, `zCoeff`, and prepared scene layers (`countries`, `cones`, `curves`).
 * @returns Uncompressed PKZIP archive bytes (`scene.zip`) ready for download.
 *
 * @remarks
 * Curves are split at great-circle threshold `theta = 2_000_000 / EARTH_RADIUS_METERS`
 * into short-haul and long-haul Wavefront OBJ polyline (`l`) files, matching historical `saver.ts`.
 */
export function exportSceneToZip(input: ObjExportInput): Uint8Array {
  const files: { name: string; content: string }[] = [];

  if (input.cones && input.cones.vertices.length > 0) {
    files.push({
      name: "sceneCones.obj",
      content: buildMeshObj(
        "cones",
        input.cones.vertices,
        input.cones.indices,
        input.cones.uvs,
        false,
        input.projection,
        input.zCoeff,
      ),
    });
  } else {
    files.push({ name: "sceneCones.obj", content: "o cones\n" });
  }

  if (input.saddles && input.saddles.vertices.length > 0) {
    files.push({
      name: "sceneSaddles.obj",
      content: buildMeshObj(
        "saddles",
        input.saddles.vertices,
        input.saddles.indices,
        new Float32Array(0),
        false,
        input.projection,
        input.zCoeff,
      ),
    });
  }

  if (
    input.includeCountries &&
    input.countries &&
    input.countries.vertices.length > 0
  ) {
    files.push({
      name: "country.obj",
      content: buildMeshObj(
        "countries",
        input.countries.vertices,
        input.countries.indices,
        input.countries.uvs,
        true,
        input.projection,
        input.zCoeff,
      ),
    });
  }

  const { shortIndices, longIndices } =
    input.curves && input.curves.activeCurveCount > 0
      ? splitCurveHaulIndices(input.curves)
      : { shortIndices: [], longIndices: [] };

  files.push({
    name: "sceneCurvesShortHaul.obj",
    content: buildCurvesObj(
      "curvesShortHaul",
      shortIndices,
      input.curves?.pointsPerCurve ?? 12,
      input.curves?.vertices ?? new Float32Array(0),
      input.projection,
      input.zCoeff,
    ),
  });
  files.push({
    name: "sceneCurvesLongHaul.obj",
    content: buildCurvesObj(
      "curvesLongHaul",
      longIndices,
      input.curves?.pointsPerCurve ?? 12,
      input.curves?.vertices ?? new Float32Array(0),
      input.projection,
      input.zCoeff,
    ),
  });

  return buildZipArchive(files);
}
