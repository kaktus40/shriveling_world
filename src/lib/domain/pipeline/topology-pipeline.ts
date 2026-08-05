import {
    buildDynamicTownTopology,
    type StaticTownPrecompute,
    type DynamicTownTopology,
} from '$lib/domain/precompute';
import { packCityMatricesColumns } from '$lib/compute/shared/final-cone-geometry';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { TopologySignature, DatasetComputeContext } from './types';
import { computeTpays } from './tpays-pipeline';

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
    const staticTown = await gpuEngine.computeStaticTown(preparedDataset, sectorCount, neighborLimit);
    const dynamicTownTopology = buildDynamicTownTopology(preparedDataset, staticTown);
    const cityCount = Math.min(preparedDataset.cities.length, staticTown.cityNed2EcefMatrices.length / 16);
    const cityMatrices = packCityMatricesColumns(staticTown, cityCount);

    const tPays = await computeTpays(gpuEngine, preparedDataset, azimuthSampleCount);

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
        cityMatrices,
        cityCount,
        tPays,
        azimuthSampleCount,
    };
}
