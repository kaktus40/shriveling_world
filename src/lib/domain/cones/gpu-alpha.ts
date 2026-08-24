import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { PairwiseTablePayload } from '$lib/compute/backends/pairwise-table-runtime';
import {
	prepareEdgeAlphaPhaseWebGpu,
	runEdgeAlphaPhaseWebGpu,
	disposeEdgeAlphaPhaseWebGpu,
	extractEdgeAlphaPhaseWithWebGl2,
	type EdgeAlphaPhaseInputs,
	type GpuResidentAlphaChain,
} from '$lib/compute/backends/edge-alpha-phase-runtime';
import {
	prepareEdgeAlphaPhaseWebGpuFused,
	runEdgeAlphaPhaseWebGpuFused,
	disposeEdgeAlphaPhaseWebGpuFused,
	type FusedEdgeAlphaPhaseInputs,
	type PreparedEdgeAlphaPhaseFused,
	runEdgeAlphaPhaseWebGl2Fused,
	type FusedEdgeAlphaPhaseInputsWebGl2,
} from '$lib/compute/backends/edge-alpha-phase-runtime';
import {
	prepareEdgeAlphaPhaseWebGl2,
	type EdgeAlphaPhaseInputs as EdgeAlphaPhaseInputsWebGl2,
} from '$lib/compute/backends/edge-alpha-phase-runtime';
import {
	preparePairwiseTableWebGl2,
	runPairwiseTableWebGl2,
} from '$lib/compute/backends/pairwise-table-runtime';
import {
	buildEdgeAlphaAtlas,
	buildModeAlphaTable,
	type EdgeAlphaAtlas,
	type EdgeAlphaPhaseOutput,
	type ModeAlphaTable,
} from '$lib/domain/topology';
import type { ScientificDatasetTimeline } from '$lib/domain/dataset';
import type { ConePreparedDataset } from '$lib/domain/cones/types';
import { runPairwiseTableWebGpu, preparePairwiseTableWebGpu, disposePairwiseTableWebGpu } from '$lib/compute/backends/pairwise-table-runtime';

export interface GpuAlphaChainResult {
	readonly atlas: EdgeAlphaAtlas;
	readonly modeTable: ModeAlphaTable;
	readonly phase?: EdgeAlphaPhaseOutput;
	readonly gpuResidentChain?: GpuResidentAlphaChain;
}

async function extractWebGpuDevice(gpuEngine: ConeGpuEngine): Promise<GPUDevice> {
	const e = gpuEngine as any;
	// WebGpuRawConeEngine: device._device (RawGpuDevice wraps GPUDevice)
	if (e.device?._device) return e.device._device;
	if (e.device?.device) return e.device.device;
	// Fallback patterns
	if (e._device) return e._device;
	if (e._engine?._device) return e._engine._device;
	throw new Error('Cannot extract GPUDevice from WebGPU engine');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractWebGl2Context(gpuEngine: ConeGpuEngine): WebGL2RenderingContext {
	const engine = gpuEngine as any;
	return engine.gl ?? (() => { throw new Error('Cannot extract WebGL2RenderingContext from engine'); })();
}

// ── Full GPU alpha chain: ⑤ only ─────────────────────────────────────────────

export async function computeGpuAlphaChain(
	gpuEngine: ConeGpuEngine,
	preparedDataset: ConePreparedDataset,
	pairwiseTable?: PairwiseTablePayload,
): Promise<GpuAlphaChainResult> {
	const merged = preparedDataset.scientificDataset;
	const timeline = preparedDataset.scientificTimeline;
	if (!merged || !timeline || timeline.years.length === 0) {
		throw new Error('computeGpuAlphaChain: missing scientificDataset or timeline');
	}

	const atlas = buildEdgeAlphaAtlas(merged, preparedDataset, timeline, pairwiseTable);

	if (gpuEngine.profile === 'webgpu') {
		return computeGpuAlphaChainWebGpu(gpuEngine, preparedDataset, atlas, timeline);
	}
	return computeGpuAlphaChainWebGl2(gpuEngine, preparedDataset, atlas, timeline);
}

async function computeGpuAlphaChainWebGpu(
	gpuEngine: ConeGpuEngine,
	preparedDataset: ConePreparedDataset,
	atlas: EdgeAlphaAtlas,
	timeline: ScientificDatasetTimeline,
): Promise<GpuAlphaChainResult> {
	const device = await extractWebGpuDevice(gpuEngine);

	// ⑤ FUSED: pairwise table + atlas + phase in one dispatch
	const modeTable = buildModeAlphaTable(timeline, atlas.modes);
	const pairwisePrepared = await preparePairwiseTableWebGpu(device);
	const pairwiseTable = await runPairwiseTableWebGpu(device, pairwisePrepared, preparedDataset);
	try {
		const fusedInputs: FusedEdgeAlphaPhaseInputs = {
			pairwiseTable: { azimuthBits: pairwiseTable.azimuthBits, distanceRadians: pairwiseTable.distanceRadians },
			atlas,
			modeAlphaTable: modeTable,
			timeline,
		};
		const phasePrepared = await prepareEdgeAlphaPhaseWebGpuFused(device);
		const result = await runEdgeAlphaPhaseWebGpuFused(device, phasePrepared, fusedInputs, { gpuResident: true, skipReadback: true });
		return { atlas, modeTable, phase: result.phase, gpuResidentChain: result.gpuResidentChain };
	} finally {
		disposeEdgeAlphaPhaseWebGpuFused(phasePrepared);
		disposePairwiseTableWebGpu(pairwisePrepared);
	}
}

async function computeGpuAlphaChainWebGl2(
	gpuEngine: ConeGpuEngine,
	preparedDataset: ConePreparedDataset,
	atlas: EdgeAlphaAtlas,
	timeline: ScientificDatasetTimeline,
): GpuAlphaChainResult {
	const gl = extractWebGl2Context(gpuEngine);

	// ⑤ FUSED: pairwise table + atlas + phase in one TF pass
	const modeTable = buildModeAlphaTable(timeline, atlas.modes);
	const pairwisePrepared = await preparePairwiseTableWebGl2(gl);
	const pairwiseTable = await runPairwiseTableWebGl2(gl, pairwisePrepared, preparedDataset);
	try {
		const fusedInputs: FusedEdgeAlphaPhaseInputsWebGl2 = {
			pairwiseTable: { azimuthBits: pairwiseTable.azimuthBits, distanceRadians: pairwiseTable.distanceRadians },
			edgePairIndexes: atlas.edgePairIndexes,
			atlas,
			modeAlphaTable: modeTable,
			timeline,
		};
		const phasePrepared = prepareEdgeAlphaPhaseWebGl2Fused(gl);
		const phase = runEdgeAlphaPhaseWebGl2Fused(gl, phasePrepared, fusedInputs);
		return { atlas, modeTable, phase };
	} finally {
		disposeEdgeAlphaPhaseWebGl2Fused(phasePrepared);
	}
}

/** Build the full GPU alpha chain (⑤ only) using raw device/GL, bypassing the engine abstraction. */
export async function computeGpuAlphaChainDirect(
	profile: 'webgpu' | 'webgl2',
	preparedDataset: ConePreparedDataset,
	deviceOrGl: GPUDevice | WebGL2RenderingContext,
	pairwiseTable?: PairwiseTablePayload,
): Promise<GpuAlphaChainResult> {
	const merged = preparedDataset.scientificDataset;
	const timeline = preparedDataset.scientificTimeline;
	if (!merged || !timeline || timeline.years.length === 0) {
		throw new Error('computeGpuAlphaChainDirect: missing scientificDataset or timeline');
	}
	const atlas = buildEdgeAlphaAtlas(merged, preparedDataset, timeline, pairwiseTable);
	if (profile === 'webgpu') {
		const device = deviceOrGl as GPUDevice;
		const modeTable = buildModeAlphaTable(timeline, atlas.modes);
		const phaseInputs: EdgeAlphaPhaseInputs = { atlas, modeAlphaTable: modeTable, timeline };
		const phasePrepared = await prepareEdgeAlphaPhaseWebGpu(device);
		try {
			const result = await runEdgeAlphaPhaseWebGpu(device, phasePrepared, phaseInputs, { gpuResident: true });
			return { atlas, modeTable, phase: result.phase, gpuResidentChain: result.gpuResidentChain };
		} finally {
			disposeEdgeAlphaPhaseWebGpu(phasePrepared);
		}
	} else {
		const gl = deviceOrGl as WebGL2RenderingContext;
		const modeTable = buildModeAlphaTable(timeline, atlas.modes);
		const inputs: EdgeAlphaPhaseInputs = { atlas, modeAlphaTable: modeTable, timeline };
		const phase = extractEdgeAlphaPhaseWithWebGl2(gl, inputs);
		return { atlas, modeTable, phase };
	}
}
