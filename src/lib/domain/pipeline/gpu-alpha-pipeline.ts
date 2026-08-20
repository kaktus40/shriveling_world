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
	buildEdgeAlphaAtlas,
	buildModeAlphaTable,
	type EdgeAlphaAtlas,
	type EdgeAlphaPhaseOutput,
	type ModeAlphaTable,
} from '$lib/domain/precompute';
import type { ScientificDatasetTimeline } from '$lib/domain/data';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';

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
		return computeGpuAlphaChainWebGpu(gpuEngine, atlas, timeline);
	}
	return computeGpuAlphaChainWebGl2(gpuEngine, atlas, timeline);
}

async function computeGpuAlphaChainWebGpu(
	gpuEngine: ConeGpuEngine,
	atlas: EdgeAlphaAtlas,
	timeline: ScientificDatasetTimeline,
): Promise<GpuAlphaChainResult> {
	const device = await extractWebGpuDevice(gpuEngine);

	// ⑤: phase batchée — atlas CPU utilisé directement (pas de pairwise+atlas GPU)
	const modeTable = buildModeAlphaTable(timeline, atlas.modes);
	const phaseInputs: EdgeAlphaPhaseInputs = { atlas, modeAlphaTable: modeTable, timeline };
	const phasePrepared = await prepareEdgeAlphaPhaseWebGpu(device);
	try {
		const result = await runEdgeAlphaPhaseWebGpu(device, phasePrepared, phaseInputs, { gpuResident: true, skipReadback: true });
		return { atlas, modeTable, phase: result.phase, gpuResidentChain: result.gpuResidentChain };
	} finally {
		disposeEdgeAlphaPhaseWebGpu(phasePrepared);
	}
}

function computeGpuAlphaChainWebGl2(
	gpuEngine: ConeGpuEngine,
	atlas: EdgeAlphaAtlas,
	timeline: ScientificDatasetTimeline,
): GpuAlphaChainResult {
	const gl = extractWebGl2Context(gpuEngine);
	const modeTable = buildModeAlphaTable(timeline, atlas.modes);
	const inputs: EdgeAlphaPhaseInputs = { atlas, modeAlphaTable: modeTable, timeline };
	const phase = extractEdgeAlphaPhaseWithWebGl2(gl, inputs);
	return { atlas, modeTable, phase };
}

/** Build the full GPU alpha chain (⑤ only) using raw device/GL, bypassing the engine abstraction. */
export async function computeGpuAlphaChainDirect(
	profile: 'webgpu' | 'webgl2',
	preparedDataset: ConePreparedDataset,
	deviceOrGl: GPUDevice | WebGL2RenderingContext,
	pairwiseTable?: PairwiseTablePayload,
	options?: { skipReadback?: boolean },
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
			const result = await runEdgeAlphaPhaseWebGpu(device, phasePrepared, phaseInputs, { gpuResident: true, skipReadback: options?.skipReadback ?? false });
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
