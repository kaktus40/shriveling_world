import { createAnnualCache, type AnnualCache } from '$lib/application/app/annual-cache';
import { createRawConesCache, type RawConesCache } from '$lib/application/app/raw-cones-cache';
import type { ConeGpuRawConesOutput } from '$lib/compute/backends/cone-compute-backend';
import type { AnnualCurveCacheEntry, DynamicTownPrecompute, AnnualEdgeSamples } from '$lib/domain/precompute';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';
import { MAX_CONE_LENGTH_METERS } from '$lib/compute/shared/constants';

export class AnnualCacheManager {
    private rawConesCache: RawConesCache<ConeGpuRawConesOutput> | null = null;
    private rawConesCacheSignature: string | null = null;
    private annualCurveCache: AnnualCache<AnnualCurveCacheEntry> | null = null;
    private annualDynamicTown: AnnualCache<DynamicTownPrecompute> | null = null;
    private annualEdgeSamples: AnnualCache<AnnualEdgeSamples> | null = null;
    private disposed = false;

    constructor() {}

    buildRawConesCacheSignature(
        preparedDataset: ConePreparedDataset,
        profile: string,
        neighborLimit: number,
        azimuthSampleCount: number,
        attenuationRadians: number,
    ): string {
        return [
            preparedDataset.datasetKey,
            preparedDataset.cities.length,
            preparedDataset.edges.length,
            preparedDataset.yearValues.join(','),
            profile,
            neighborLimit,
            azimuthSampleCount,
            attenuationRadians,
        ].join('|');
    }

    setupRawConesCache(
        preparedDataset: ConePreparedDataset,
        gpuEngine: ConeGpuEngine,
        staticTown: any,
        cityCount: number,
        azimuthSampleCount: number,
        neighborLimit: number,
        attenuationRadians: number,
        dynamicTown: AnnualCache<DynamicTownPrecompute>,
        edgeSamples: AnnualCache<AnnualEdgeSamples>,
    ): RawConesCache<ConeGpuRawConesOutput> {
        const signature = this.buildRawConesCacheSignature(
            preparedDataset,
            gpuEngine.profile,
            neighborLimit,
            azimuthSampleCount,
            attenuationRadians,
        );

        if (this.rawConesCache && this.rawConesCacheSignature === signature) {
            return this.rawConesCache;
        }

        this.rawConesCache?.dispose();
        this.rawConesCache = createRawConesCache<ConeGpuRawConesOutput>(async (cacheYear: number) => {
            const cachedDynamicTown = await dynamicTown.get(cacheYear);
            if (!cachedDynamicTown) {
                throw new Error(`Cone pipeline has no dynamic-town data for year ${cacheYear}.`);
            }
            await gpuEngine.prepareRawCones(cityCount, azimuthSampleCount);
            const cachedAnnualEdgeSamples = await edgeSamples.get(cacheYear);
            const rawCones = await gpuEngine.dispatchRawCones(
                staticTown,
                cachedDynamicTown,
                MAX_CONE_LENGTH_METERS,
                cachedAnnualEdgeSamples?.cones,
                attenuationRadians,
                { mode: 'native' },
            );
            if (rawCones.kind !== 'native') {
                throw new Error('Cone pipeline expected native raw-cones output');
            }
            return rawCones;
        });
        this.rawConesCacheSignature = signature;
        this.rawConesCache.schedule(preparedDataset.yearValues);
        return this.rawConesCache;
    }

    setupAnnualCache<T>(
        compute: (year: number) => Promise<T>,
        years: readonly number[],
        priorityYear: number | null,
    ): AnnualCache<T> {
        const cache = createAnnualCache<T>(compute);
        cache.schedule(years, priorityYear);
        return cache;
    }

    invalidateAll(): void {
        this.rawConesCache?.dispose();
        this.rawConesCache = null;
        this.rawConesCacheSignature = null;
        this.annualCurveCache?.dispose();
        this.annualCurveCache = null;
        this.annualDynamicTown?.dispose();
        this.annualDynamicTown = null;
        this.annualEdgeSamples?.dispose();
        this.annualEdgeSamples = null;
    }

    dispose(): void {
        this.disposed = true;
        this.invalidateAll();
    }
}
