import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Meshes/buffer';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { WebGpuComputeBackend } from './webgpu-backend';

export interface WebGpuBindableBufferProofResult {
	readonly success: boolean;
	readonly positions?: number[];
	readonly totalVertices?: number;
	readonly error?: string;
	readonly phases?: Record<string, number | string>;
}

const TRIANGLE_POSITIONS = new Float32Array([0, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0]);

/**
 * Lot R1 proof of concept. Validates the architectural unknown of Lot R: a
 * `StorageBuffer` created with the VERTEX flag can be bound DIRECTLY as the
 * positions `VertexBuffer` of a Babylon mesh rendered by the same `WebGPUEngine`
 * (no CPU upload, no readback on the render path).
 *
 * The buffer is filled with `StorageBuffer.update` here so the proof isolates
 * the binding mechanism (the novel part). Writing it through a `ComputeShader`
 * is standard Babylon usage and is tracked separately as R1b.
 */
export async function runWebGpuBindableBufferProof(canvas: HTMLCanvasElement): Promise<WebGpuBindableBufferProofResult> {
	const phases: Record<string, number | string> = {};
	let engine: WebGPUEngine | null = null;
	try {
		const t0 = performance.now();
		const webgpuAvailable = typeof navigator.gpu;
		phases.webgpuType = webgpuAvailable;
		if (webgpuAvailable !== 'undefined') {
			try {
				const a = await navigator.gpu.requestAdapter();
				phases.adapterFound = a ? 'yes' : 'no';
				if (a) {
					const d = await a.requestDevice();
					phases.deviceCreated = d ? 'yes' : 'no';
				}
			} catch (e) {
				phases.adapterError = String(e);
			}
		}
		engine = new WebGPUEngine(canvas, { antialias: true });
		phases.engineCreated = 'yes';
		await engine.initAsync();
		phases.engineInit = Math.round(performance.now() - t0);

		const scene = new Scene(engine);
		scene.clearColor = new Color4(0, 0, 0, 1);
		const camera = new ArcRotateCamera('proof-camera', Math.PI / 2, Math.PI / 2, 3, Vector3.Zero(), scene);
		camera.minZ = 0.1;
		scene.activeCamera = camera;

		const backend = new WebGpuComputeBackend(engine);
		const vertexCount = TRIANGLE_POSITIONS.length / 3;
		const storage = backend.createVertexStorageBuffer(
			TRIANGLE_POSITIONS.byteLength,
			'proof-positions',
		);

		const tWrite = performance.now();
		storage.update(TRIANGLE_POSITIONS);
		phases.bufferWrite = Math.round(performance.now() - tWrite);

		const positionsVertexBuffer = new VertexBuffer(engine, storage.getBuffer(), 'position', {
			takeBufferOwnership: false,
		});
		const mesh = new Mesh('proof', scene);
		mesh.setVerticesBuffer(positionsVertexBuffer);
		mesh.setIndices([0, 1, 2], vertexCount);
		const totalVertices = mesh.getTotalVertices() || vertexCount;

		const tRender = performance.now();
		scene.render();
		phases.render = Math.round(performance.now() - tRender);

		const read = await storage.read(0, undefined, undefined, true);
		const positions = Array.from(new Float32Array(read.buffer, read.byteOffset, TRIANGLE_POSITIONS.length));

		mesh.dispose();
		storage.dispose();
		return { success: true, positions, totalVertices, phases };
	} catch (error) {
		try { engine?.dispose(); } catch { /* dispose may throw if init was incomplete */ }
		return {
			success: false,
			error: error instanceof Error ? `${error.message}` : String(error),
			phases,
		};
	}
}
