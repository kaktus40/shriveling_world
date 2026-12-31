/**
 * @module tests/scene/scene-adapters.test
 * Unit/integration tests for `L20-SCENE-ADAPTERS` (`REQ-SYS-003`, `REQ-CORE-001`):
 * Babylon.js and Three.js adapters consume published outputs only, convert
 * ECEF `(x, y, z)` to renderer Y-up `(x, z, -y)` at the boundary, attach
 * picking metadata, and clear/dispose cleanly without scientific calculations.
 */

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ecefToSceneCoords } from "../../src/scene/adapter.js";
import { createBabylonSceneAdapter } from "../../src/scene/babylon/index.js";
import { createThreeSceneAdapter } from "../../src/scene/three/index.js";

describe("REQ-SYS-003 & REQ-CORE-001: L20-SCENE-ADAPTERS", () => {
  it("converts ECEF (x, y, z) to Y-up (x, z, -y) at the adapter boundary", () => {
    const ecef = new Float32Array([100, 200, 300, -10, 20, -30]);
    const sceneCoords = ecefToSceneCoords(ecef);
    expect(Array.from(sceneCoords)).toEqual([100, 300, -200, -10, -30, -20]);
  });

  it("Three.js adapter consumes published outputs, attaches picking metadata, clears, and disposes", () => {
    const threeScene = new THREE.Scene();
    const adapter = createThreeSceneAdapter(threeScene);
    adapter.resetScene({
      worldMapUrl: "world.png",
      countriesGeoJsonUrl: "countries.geojson",
    });

    const summary = adapter.applyPublishedOutputs({
      countries: {
        vertices: new Float32Array([10, 20, 30, 40, 50, 60, 70, 80, 90]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
      cones: {
        vertices: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
      curves: {
        vertices: new Float32Array([0, 0, 0, 100, 200, 300]),
        indices: new Uint32Array([0, 1]),
      },
    });

    expect(summary.appliedGroups).toEqual(["countries", "cones", "curves"]);
    expect(adapter.getPickingMetadata("sw-countries")?.kind).toBe("country");
    expect(adapter.getPickingMetadata("sw-cones")?.kind).toBe("cone");
    expect(adapter.getPickingMetadata("sw-curves")?.kind).toBe("curve");

    const countryObj = threeScene.getObjectByName("sw-countries") as THREE.Mesh;
    expect(countryObj).toBeDefined();
    const pos = countryObj.geometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    expect(Array.from(pos.array)).toEqual([
      10, 30, -20, 40, 60, -50, 70, 90, -80,
    ]);

    adapter.applyPublishedOutputs({
      corridors: {
        vertices: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
      cones: {
        vertices: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
    });
    const corridorObj = threeScene.getObjectByName(
      "sw-corridors",
    ) as THREE.Mesh;
    const coneObj = threeScene.getObjectByName("sw-cones") as THREE.Mesh;
    expect(corridorObj.renderOrder).toBe(1);
    expect((corridorObj.material as THREE.Material).stencilWrite).toBe(true);
    expect((corridorObj.material as THREE.Material).stencilRef).toBe(1);
    expect(coneObj.renderOrder).toBe(2);
    expect((coneObj.material as THREE.Material).stencilFunc).toBe(
      THREE.NotEqualStencilFunc,
    );
    expect((coneObj.material as THREE.Material).stencilRef).toBe(1);

    adapter.clearPrimitives();
    expect(threeScene.getObjectByName("sw-countries")).toBeUndefined();
    adapter.dispose();
  });

  it("Babylon.js adapter consumes published outputs, attaches picking metadata, clears, and disposes", () => {
    const meshes = new Map<
      string,
      {
        name: string;
        metadata: unknown;
        positions?: Float32Array;
        indices?: Uint32Array;
        uvs?: Float32Array;
        disposed: boolean;
      }
    >();
    const lights: string[] = [];
    const mockBabylonScene = {
      addLightName(name: string) {
        lights.push(name);
      },
      upsertMesh(
        name: string,
        data: {
          positions: Float32Array;
          indices: Uint32Array;
          uvs?: Float32Array;
          metadata: unknown;
        },
      ) {
        meshes.set(name, {
          name,
          metadata: data.metadata,
          positions: data.positions,
          indices: data.indices,
          uvs: data.uvs,
          disposed: false,
        });
      },
      removeMesh(name: string) {
        const m = meshes.get(name);
        if (m) {
          m.disposed = true;
          meshes.delete(name);
        }
      },
    };

    const adapter = createBabylonSceneAdapter(mockBabylonScene);
    adapter.resetScene();

    const summary = adapter.applyPublishedOutputs({
      countries: {
        vertices: new Float32Array([10, 20, 30, 40, 50, 60, 70, 80, 90]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
      cones: {
        vertices: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
    });

    expect(summary.appliedGroups).toEqual(["countries", "cones"]);
    expect(adapter.getPickingMetadata("sw-countries")?.kind).toBe("country");
    expect(adapter.getPickingMetadata("sw-cones")?.kind).toBe("cone");
    expect(Array.from(meshes.get("sw-countries")?.positions ?? [])).toEqual([
      10, 30, -20, 40, 60, -50, 70, 90, -80,
    ]);

    adapter.clearPrimitives();
    expect(meshes.size).toBe(0);
    adapter.dispose();
  });
});
