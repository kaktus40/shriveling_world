import { createAnnualCache, type AnnualCache } from '$lib/application/app/annual-cache';
import { createRawConesCache, type RawConesCache } from '$lib/application/app/raw-cones-cache';
import type { ConeGpuFusedConesOutput } from '$lib/compute/backends/cone-compute-backend';
import type { AnnualCurveCacheEntry, DynamicTownPrecompute, AnnualEdgeSamples } from '$lib/domain/precompute';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';
import { MAX_CONE_LENGTH_METERS } from '$lib/compute/shared/constants';
import { buildDynamicTownPrecomputeForYear, buildDynamicTownTopology, buildEdgeAlphaAtlas, buildModeAlphaTable, computeEdgeAlphaPhase, buildAnnualConeSamplesFromPhase, buildAnnualCurveSamplesForPreparedDataset, buildAnnualEdgeSamplesForPreparedDataset, type EdgeAlphaAtlas, type EdgeAlphaPhaseOutput, type ModeAlphaTable } from '$lib/domain/precompute';
import type { StaticTownPrecompute } from '$lib/domain/precompute';
import type { GpuResidentAlphaChain } from '$lib/compute/backends/edge-alpha-phase-runtime';
import { buildAnnualCurveCacheEntryForPreparedDataset } from '$lib/domain/precompute';
import type { DatasetComputeContext } from './types';

const EMPTY_ANNUAL_EDGE_SAMPLES: AnnualEdgeSamples = {
	curves: {
		curveEdgePairs: new Uint32Array(0),
		curveTransportModeCodes: new Uint32Array(0),
		curveControlPointsEcef: new Float32Array(0),
		thetaRadians: new Float32Array(0),
		modelledSpeedKph: new Float32Array(0),
		speedRatio: new Float32Array(0),
	},
	cones: {
		cityEdgeOffsets: new Uint32Array(0),
		cityEdgeCounts: new Uint32Array(0),
		edgeDestinationCityIndexes: new Uint32Array(0),
		edgeTransportModeCodes: new Uint32Array(0),
		edgeAzimuthRadians: new Float32Array(0),
		edgeAlphaRadians: new Float32Array(0),
	},
};

export class AnnualCacheManager {
    private fusedConesCache: RawConesCache<ConeGpuFusedConesOutput> | null = null;
    private fusedConesCacheSignature: string | null = null;
    private annualCurveCache: AnnualCache<AnnualCurveCacheEntry> | null = null;
    private annualDynamicTown: AnnualCache<DynamicTownPrecompute> | null = null;
    private annualEdgeSamples: AnnualCache<AnnualEdgeSamples> | null = null;
    private edgeAlphaAtlas: EdgeAlphaAtlas | null = null;
    private edgeAlphaModeTable: ModeAlphaTable | null = null;
    private edgeAlphaPhase: EdgeAlphaPhaseOutput | null = null;
    private edgeAlphaCacheKey: string | null = null;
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
        staticTown?: StaticTownPrecompute,
    ): AnnualCache<AnnualCurveCacheEntry> {
        if (this.annualCurveCache) {
            this.annualCurveCache.schedule(preparedDataset.yearValues, priorityYear);
            return this.annualCurveCache;
        }
        this.annualCurveCache = createAnnualCache<AnnualCurveCacheEntry>(async (year: number) => {
            const entry = buildAnnualCurveCacheEntryForPreparedDataset(preparedDataset, year, staticTown);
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
        ctx?: DatasetComputeContext,
    ): AnnualCache<AnnualEdgeSamples> {
        if (this.annualEdgeSamples) {
            this.annualEdgeSamples.schedule(preparedDataset.yearValues, priorityYear);
            return this.annualEdgeSamples;
        }

        const merged = preparedDataset.scientificDataset;
        const timeline = preparedDataset.scientificTimeline;
        const cityCount = preparedDataset.cities.length;

        if (!merged || timeline.years.length === 0) {
            this.annualEdgeSamples = createAnnualCache<AnnualEdgeSamples>(async (year: number) => {
                const yearlySamples = await import('$lib/domain/precompute').then(m =>
                    m.buildAnnualEdgeSamplesForPreparedDataset(preparedDataset, staticTown, year)
                );
                return yearlySamples ?? EMPTY_ANNUAL_EDGE_SAMPLES;
            });
            this.annualEdgeSamples.schedule(preparedDataset.yearValues, priorityYear);
            return this.annualEdgeSamples;
        }

        const cacheKey = `${preparedDataset.datasetKey}|${preparedDataset.cities.length}|${preparedDataset.edges.length}|${timeline.years.join(',')}`;
        const hasGpuResident = !!ctx?.gpuResidentAlphaChain;
        if (this.edgeAlphaCacheKey !== cacheKey || (!this.edgeAlphaPhase && !hasGpuResident)) {
            if (ctx?.edgeAlphaPhase && ctx.edgeAlphaAtlas && ctx.edgeAlphaModeTable) {
                this.edgeAlphaAtlas = ctx.edgeAlphaAtlas;
                this.edgeAlphaModeTable = ctx.edgeAlphaModeTable;
                this.edgeAlphaPhase = ctx.edgeAlphaPhase;
            } else if (!hasGpuResident) {
                this.edgeAlphaAtlas = buildEdgeAlphaAtlas(merged, preparedDataset, timeline);
                this.edgeAlphaModeTable = buildModeAlphaTable(timeline, this.edgeAlphaAtlas.modes);
                this.edgeAlphaPhase = computeEdgeAlphaPhase(this.edgeAlphaAtlas, this.edgeAlphaModeTable, timeline);
            }
            if (ctx?.edgeAlphaAtlas) {
                this.edgeAlphaAtlas = ctx.edgeAlphaAtlas;
            }
            this.edgeAlphaCacheKey = cacheKey;
        }

        if (hasGpuResident) {
            // GPU-resident path: skip CPU cone assembly entirely — the GPU filter pass produces links per-year.
            this.annualEdgeSamples = createAnnualCache<AnnualEdgeSamples>(async (year: number) => {
                const curves = buildAnnualCurveSamplesForPreparedDataset(preparedDataset, staticTown, year);
                return { curves, cones: EMPTY_ANNUAL_EDGE_SAMPLES.cones };
            });
        } else {
            this.annualEdgeSamples = createAnnualCache<AnnualEdgeSamples>(async (year: number) => {
                const yearIndex = preparedDataset.yearValues.indexOf(year);
                if (yearIndex < 0 || !this.edgeAlphaPhase || !this.edgeAlphaAtlas) {
                    return buildAnnualEdgeSamplesForPreparedDataset(preparedDataset, staticTown, year) ?? EMPTY_ANNUAL_EDGE_SAMPLES;
                }
                const curves = buildAnnualCurveSamplesForPreparedDataset(preparedDataset, staticTown, year);
                const cones = buildAnnualConeSamplesFromPhase(this.edgeAlphaAtlas, this.edgeAlphaPhase, yearIndex, cityCount);
                return { curves, cones };
            });
        }
        this.annualEdgeSamples.schedule(preparedDataset.yearValues, priorityYear);
        return this.annualEdgeSamples;
    }

    buildFusedConesCacheSignature(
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
        gpuResidentAlphaChain?: GpuResidentAlphaChain,
    ): RawConesCache<ConeGpuFusedConesOutput> {
        const signature = this.buildFusedConesCacheSignature(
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
            const gpuOptions = gpuResidentAlphaChain
                ? { mode: 'native' as const, gpuResidentAlphaChain, yearIndex: preparedDataset.yearValues.indexOf(cacheYear) }
                : { mode: 'native' as const };
            const fusedCones = await gpuEngine.dispatchFusedCones(
                staticTown,
                cachedDynamicTown,
                MAX_CONE_LENGTH_METERS,
                undefined,
                attenuationRadians,
                gpuOptions,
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
        this.fusedConesCache?.dispose();
        this.fusedConesCache = null;
        this.fusedConesCacheSignature = null;
        this.annualCurveCache?.dispose();
        this.annualCurveCache = null;
        this.annualDynamicTown?.dispose();
        this.annualDynamicTown = null;
        this.annualEdgeSamples?.dispose();
        this.annualEdgeSamples = null;
        this.edgeAlphaAtlas = null;
        this.edgeAlphaModeTable = null;
        this.edgeAlphaPhase = null;
        this.edgeAlphaCacheKey = null;
    }

    dispose(): void {
        this.disposed = true;
        this.invalidateAll();
    }
}
