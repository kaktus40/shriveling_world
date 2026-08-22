import {
    buildDynamicTownTopology,
    type StaticTownPrecompute,
    type DynamicTownTopology,
} from '$lib/domain/topology';
import type { ConePreparedDataset } from '$lib/domain/cones/types';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { TopologySignature, DatasetComputeContext } from './types';
import { computeTpays } from '../topology/static-town/tpays';
import { computeGpuAlphaChain } from './gpu-alpha';

export function buildTopologySignature(
    preparedDataset: ConePreparedDataset,
    sectorCount: number,
): string {
    return [
        preparedDataset.datasetKey,
        preparedDataset.cities.length,
        preparedDataset.edges.length,
        preparedDataset.yearValues.join(','),
        sectorCount,
    ].join('|');
}

export function buildDatasetSignature(
    preparedDataset: ConePreparedDataset,
    sectorCount: number,
    neighborLimit: number,
): string {
    return [buildTopologySignature(preparedDataset, sectorCount), neighborLimit].join('|');
}

export async function prepareDatasetContext(
    preparedDataset: ConePreparedDataset,
    sectorCount: number,
    neighborLimit: number,
    gpuEngine: ConeGpuEngine,
    azimuthSampleCount: number,
): Promise<DatasetComputeContext> {
    console.log('[SNIFFER] prepareDatasetContext START', gpuEngine.profile, 'cities=', preparedDataset.cities.length);
    const t0 = performance.now();
    console.log('[SNIFFER] prepareDatasetContext: computeStaticTown START');
    const staticTown = await gpuEngine.computeStaticTown(preparedDataset, sectorCount, neighborLimit);
    console.log('[SNIFFER] prepareDatasetContext: computeStaticTown DONE in', (performance.now() - t0).toFixed(0), 'ms');
    const t1 = performance.now();
    const dynamicTownTopology = buildDynamicTownTopology(preparedDataset, staticTown);
    const cityCount = Math.min(preparedDataset.cities.length, staticTown.cityNed2EcefMatrices.length / 16);

    let edgeAlphaAtlas: DatasetComputeContext['edgeAlphaAtlas'];
    let edgeAlphaModeTable: DatasetComputeContext['edgeAlphaModeTable'];
    let edgeAlphaPhase: DatasetComputeContext['edgeAlphaPhase'];
    let gpuResidentAlphaChain: DatasetComputeContext['gpuResidentAlphaChain'];

    const merged = preparedDataset.scientificDataset;
    const timeline = preparedDataset.scientificTimeline;
    if (merged && timeline && timeline.years.length > 0) {
        try {
            console.log('[SNIFFER] prepareDatasetContext: computeGpuAlphaChain START');
            const alphaResult = await computeGpuAlphaChain(gpuEngine, preparedDataset, staticTown.pairwiseTable);
            console.log('[SNIFFER] prepareDatasetContext: computeGpuAlphaChain DONE in', (performance.now() - t1).toFixed(0), 'ms');
            edgeAlphaAtlas = alphaResult.atlas;
            edgeAlphaModeTable = alphaResult.modeTable;
            edgeAlphaPhase = alphaResult.phase;
            gpuResidentAlphaChain = alphaResult.gpuResidentChain;
        } catch (e) {
            console.error('[SNIFFER] prepareDatasetContext: computeGpuAlphaChain FAILED', e);
        }
    } else {
        console.log('[SNIFFER] prepareDatasetContext: SKIP computeGpuAlphaChain (no scientificDataset/timeline)');
    }

    const t2 = performance.now();
    console.log('[SNIFFER] prepareDatasetContext: computeTpays START');
    const tPays = await computeTpays(gpuEngine, preparedDataset, azimuthSampleCount);
    console.log('[SNIFFER] prepareDatasetContext: computeTpays DONE in', (performance.now() - t2).toFixed(0), 'ms');

    console.log('[SNIFFER] prepareDatasetContext TOTAL:', (performance.now() - t0).toFixed(0), 'ms');
    return {
        topologySignature: {
            datasetKey: preparedDataset.datasetKey,
            cityCount: preparedDataset.cities.length,
            edgeCount: preparedDataset.edges.length,
            yearValues: preparedDataset.yearValues.join(','),
            sectorCount,
            neighborLimit,
        },
        staticTown,
        dynamicTownTopology,
        cityCount,
        tPays,
        azimuthSampleCount,
        edgeAlphaAtlas,
        edgeAlphaModeTable,
        edgeAlphaPhase,
        gpuResidentAlphaChain,
    };
}
