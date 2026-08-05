import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';

export async function computeTpays(
    gpuEngine: ConeGpuEngine,
    preparedDataset: ConePreparedDataset,
    azimuthSampleCount: number,
): Promise<Float32Array> {
    if (!preparedDataset.cityContourIndexes || preparedDataset.cityContourIndexes.length === 0) {
        return new Float32Array(0);
    }

    return gpuEngine.dispatchTpays({
        preparedDataset,
        cityContourIndexes: preparedDataset.cityContourIndexes ?? new Int32Array(0),
        countryContourNVectorBuffer: preparedDataset.countryContourNVectorBuffer ?? new Float32Array(0),
        countryContourOffsets: preparedDataset.countryContourOffsets ?? new Int32Array(0),
        countryContourSizes: preparedDataset.countryContourSizes ?? new Int32Array(0),
        azimuthSampleCount,
    });
}
