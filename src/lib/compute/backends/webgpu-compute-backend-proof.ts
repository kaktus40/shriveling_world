import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Meshes/buffer';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { WebGpuComputeBackend } from './webgpu-backend';

// Register WebGPU compute shader extensions (side-effect barrel import)
import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

export interface WebGpuComputeBackendProofResult {
	readonly success: boolean;
	readonly positions?: number[];
	readonly totalVertices?: number;
	readonly error?: string;
	readonly phases?: Record<string, number | string>;
}

const WGSL_TRIANGLE = `
@group(0) @binding(0) var<storage, read_write> positions: array<f32>;

@compute @workgroup_size(3)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
	let i = id.x;
	if (i == 0u) {
		positions[0] = 0.0; positions[1] = 0.5; positions[2] = 0.0;
	} else if (i == 1u) {
		positions[3] = -0.5; positions[4] = -0.5; positions[5] = 0.0;
	} else {
		positions[6] = 0.5; positions[7] = -0.5; positions[8] = 0.0;
	}
}
`;

export async function runWebGpuComputeBackendProof(
	canvas: HTMLCanvasElement,
): Promise<WebGpuComputeBackendProofResult> {
	const phases: Record<string, number | string> = {};
	let engine: WebGPUEngine | null = null;
	try {
		engine = new WebGPUEngine(canvas, { antialias: true });
		phases.engineCreated = 'yes';
		await engine.initAsync();
		phases.engineInit = 'yes';

		const scene = new Scene(engine);
		scene.clearColor = new Color4(0, 0, 0, 1);
		const camera = new ArcRotateCamera('proof-camera', Math.PI / 2, Math.PI / 2, 3, Vector3.Zero(), scene);
		camera.minZ = 0.1;
		scene.activeCamera = camera;

		const vertexCount = 3;
		const float3Size = 3 * 4;
		const backend = new WebGpuComputeBackend(engine);
		const storage = backend.createVertexStorageBuffer(
			vertexCount * float3Size,
			'proof-positions-cs',
		);

		const cs = backend.createComputeShader({
			name: 'triangle-write',
			wgsl: WGSL_TRIANGLE,
			bindingsMapping: {
				positions: { group: 0, binding: 0 },
			},
		});

		let shaderCompiled = false;
		let shaderError: string | null = null;
		cs.onCompiled = () => { shaderCompiled = true; };
		cs.onError = (_e, err) => { shaderError = err; };

		cs.setStorageBuffer('positions', storage);

		for (let i = 0; i < 100; i++) {
			if (cs.isReady()) break;
			if (shaderError !== null) {
				return { success: false, error: 'Compute shader error: ' + shaderError, phases };
			}
			await new Promise(r => setTimeout(r, 100));
		}
		if (!cs.isReady()) {
			return { success: false, error: 'Compute shader not ready after 10s', phases };
		}
		if (!cs.dispatch(1, 1, 1)) {
			return { success: false, error: 'Compute dispatch failed', phases };
		}
		phases.computeDispatch = 'yes';

		const positionsVertexBuffer = new VertexBuffer(engine, storage.getBuffer(), 'position', {
			takeBufferOwnership: false,
		});
		const mesh = new Mesh('proof', scene);
		mesh.setVerticesBuffer(positionsVertexBuffer);
		mesh.setIndices([0, 1, 2], vertexCount);
		const totalVertices = mesh.getTotalVertices() || vertexCount;

		scene.render();
		phases.render = 'yes';

		const read = await storage.read(0, undefined, undefined, true);
		const positions = Array.from(new Float32Array(read.buffer, read.byteOffset, vertexCount * 3));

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
