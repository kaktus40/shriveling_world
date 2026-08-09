import { createAnnualCache, type AnnualCache } from '$lib/application/app/annual-cache';
import { createRawConesCache, type RawConesCache } from '$lib/application/app/raw-cones-cache';
import type { ConeGpuRawConesOutput, ConeGpuFusedConesOutput } from '$lib/compute/backends/cone-compute-backend';
import type { AnnualCurveCacheEntry, DynamicTownPrecompute, AnnualEdgeSamples } from '$lib/domain/precompute';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';
import { MAX_CONE_LENGTH_METERS } from '$lib/compute/shared/constants';
import { buildDynamicTownPrecomputeForYear, buildDynamicTownTopology } from '$lib/domain/precompute';
import type { StaticTownPrecompute } from '$lib/domain/precompute';
import { buildAnnualCurveCacheEntryForPreparedDataset } from '$lib/domain/precompute';

export class AnnualCacheManager {
    private rawConesCache: RawConesCache<ConeGpuRawConesOutput> | null = null;
    private rawConesCacheSignature: string | null = null;
    private fusedConesCache: RawConesCache<ConeGpuFusedConesOutput> | null = null;
    private fusedConesCacheSignature: string | null = null;
    private annualCurveCache: AnnualCache<AnnualCurveCacheEntry> | null = null;
    private annualDynamicTown: AnnualCache<DynamicTownPrecompute> | null = null;
    private annualEdgeSamples: AnnualCache<AnnualEdgeSamples> | null = null;
    private disposed = false;

    constructor() {}

    getDynamicTownCache(): AnnualCache<DynamicTownPrecompute> | null {
        return this.annualDynamicTown;
    }

    getEdgeSamplesCache(): AnnualCache<AnnualEdgeSamples> | null {
        return this.annualEdgeSamples;
    }

    getCurveCache(): AnnualCache<AnnualCurveCacheEntry> | null {
        return this.annualCurveCache;
    }

    setupCurveCache(
        preparedDataset: ConePreparedDataset,
        priorityYear: number | null,
    ): AnnualCache<AnnualCurveCacheEntry> {
        if (this.annualCurveCache) {
            this.annualCurveCache.schedule(preparedDataset.yearValues, priorityYear);
            return this.annualCurveCache;
        }
        this.annualCurveCache = createAnnualCache<AnnualCurveCacheEntry>(async (year: number) => {
            const entry = buildAnnualCurveCacheEntryForPreparedDataset(preparedDataset, year);
            if (!entry) {
                throw new Error(`No curve data for year ${year}`);
            }
            return entry;
        });
        this.annualCurveCache.schedule(preparedDataset.yearValues, priorityYear);
        return this.annualCurveCache;
    }

    setupDynamicTownCache(
        preparedDataset: ConePreparedDataset,
        staticTown: StaticTownPrecompute,
        priorityYear: number | null,
    ): AnnualCache<DynamicTownPrecompute> {
        if (this.annualDynamicTown) {
            this.annualDynamicTown.schedule(preparedDataset.yearValues, priorityYear);
            return this.annualDynamicTown;
        }
        const dynamicTownTopology = buildDynamicTownTopology(preparedDataset, staticTown);
        this.annualDynamicTown = createAnnualCache<DynamicTownPrecompute>(async (year: number) => {
            const yearlyData = preparedDataset.scientificTimeline.yearlyData.get(year);
            if (!yearlyData) {
                throw new Error(`Cone pipeline has no dynamic-town data for year ${year}.`);
            }
            return buildDynamicTownPrecomputeForYear(dynamicTownTopology, preparedDataset, year, yearlyData.roadAlpha);
        });
        this.annualDynamicTown.schedule(preparedDataset.yearValues, priorityYear);
        return this.annualDynamicTown;
    }

    setupEdgeSamplesCache(
        preparedDataset: ConePreparedDataset,
        staticTown: StaticTownPrecompute,
        priorityYear: number | null,
    ): AnnualCache<AnnualEdgeSamples> {
        if (this.annualEdgeSamples) {
            this.annualEdgeSamples.schedule(preparedDataset.yearValues, priorityYear);
            return this.annualEdgeSamples;
        }
        this.annualEdgeSamples = createAnnualCache<AnnualEdgeSamples>(async (year: number) => {
            const yearlySamples = await import('$lib/domain/precompute').then(m =>
                m.buildAnnualEdgeSamplesForPreparedDataset(preparedDataset, staticTown, year)
            );
            return yearlySamples ?? { curves: { curveEdgePairs: new Uint32Array(0), curveTransportModeCodes: new Uint32Array(0), curveControlPointsEcef: new Float32Array(0), thetaRadians: new Float32Array(0), modelledSpeedKph: new Float32Array(0), speedRatio: new Float32Array(0) }, cones: { cityEdgeOffsets: new Uint32Array(0), cityEdgeCounts: new Uint32Array(0), edgeDestinationCityIndexes: new Uint32Array(0), edgeTransportModeCodes: new Uint32Array(0), edgeAzimuthRadians: new Float32Array(0), edgeAlphaRadians: new Float32Array(0) } };
        });
        this.annualEdgeSamples.schedule(preparedDataset.yearValues, priorityYear);
        return this.annualEdgeSamples;
    }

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

    setupFusedConesCache(
        preparedDataset: ConePreparedDataset,
        gpuEngine: ConeGpuEngine,
        staticTown: any,
        cityCount: number,
        azimuthSampleCount: number,
        neighborLimit: number,
        attenuationRadians: number,
        dynamicTown: AnnualCache<DynamicTownPrecompute>,
        edgeSamples: AnnualCache<AnnualEdgeSamples>,
    ): RawConesCache<ConeGpuFusedConesOutput> {
        const signature = this.buildRawConesCacheSignature(
            preparedDataset,
            gpuEngine.profile,
            neighborLimit,
            azimuthSampleCount,
            attenuationRadians,
        );

        if (this.fusedConesCache && this.fusedConesCacheSignature === signature) {
            return this.fusedConesCache;
        }

        this.fusedConesCache?.dispose();
        this.fusedConesCache = createRawConesCache<ConeGpuFusedConesOutput>(async (cacheYear: number) => {
            const cachedDynamicTown = await dynamicTown.get(cacheYear);
            if (!cachedDynamicTown) {
                throw new Error(`Cone pipeline has no dynamic-town data for year ${cacheYear}.`);
            }
            const cachedAnnualEdgeSamples = await edgeSamples.get(cacheYear);
            const fusedCones = await gpuEngine.dispatchFusedCones(
                staticTown,
                cachedDynamicTown,
                MAX_CONE_LENGTH_METERS,
                cachedAnnualEdgeSamples?.cones,
                attenuationRadians,
                { mode: 'native' },
            );
            return fusedCones;
        });
        this.fusedConesCacheSignature = signature;
        this.fusedConesCache.schedule(preparedDataset.yearValues);
        return this.fusedConesCache;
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
        this.fusedConesCache?.dispose();
        this.fusedConesCache = null;
        this.fusedConesCacheSignature = null;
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
