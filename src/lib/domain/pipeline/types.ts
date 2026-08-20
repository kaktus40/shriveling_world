import type { StaticTownPrecompute, DynamicTownTopology, EdgeAlphaAtlas, EdgeAlphaPhaseOutput, ModeAlphaTable } from '$lib/domain/precompute';
import type { GpuResidentAlphaChain } from '$lib/compute/backends/edge-alpha-phase-runtime';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';

export interface TopologySignature {
    readonly datasetKey: string;
    readonly cityCount: number;
    readonly edgeCount: number;
    readonly yearValues: string;
    readonly sectorCount: number;
    readonly neighborLimit: number;
}

export interface DatasetComputeContext {
    readonly topologySignature: TopologySignature;
    readonly staticTown: StaticTownPrecompute;
    readonly dynamicTownTopology: DynamicTownTopology;
    readonly cityCount: number;
    readonly tPays: Float32Array;
    readonly azimuthSampleCount: number;
    readonly edgeAlphaAtlas?: EdgeAlphaAtlas;
    readonly edgeAlphaModeTable?: ModeAlphaTable;
    readonly edgeAlphaPhase?: EdgeAlphaPhaseOutput;
    readonly gpuResidentAlphaChain?: GpuResidentAlphaChain;
}
