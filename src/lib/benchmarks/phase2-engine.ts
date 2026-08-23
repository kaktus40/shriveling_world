// ... (imports inchangés)
import { createBabylonEngine } from '$lib/compute/backends/engine-factory';
import { createRawWebGpuConeEngine } from '$lib/compute/backends/raw-cone-runtime';
import { WebGl2ConeGpuEngine } from '$lib/compute/backends/webgl2-cone-runtime';
import { packCityMatricesColumns } from '$lib/compute/shared/final-cone-geometry';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import { APP_GLOBE_RADIUS } from '$lib/application/app/geometry';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import { buildAnnualSamples, buildAnnualConeSamplesFromPhase, buildAnnualCurveSamplesForPreparedDataset, buildEdgeAlphaAtlas, buildModeAlphaTable, computeDynamicTownPrecompute, computeEdgeAlphaPhase, type AnnualSamples, type EdgeAlphaAtlas, type EdgeAlphaPhaseOutput, type ModeAlphaTable } from '$lib/domain/topology';
import { assembleStaticTownPrecompute } from '$lib/domain/topology/static-town/assembly';
import { buildConeMeshDescriptors as buildConeMeshDescriptorsFloat32, buildNativeConeMeshDescriptors } from '$lib/application/app/cone-finalization';
import { computeFusedConesReference, buildNeighborsByCity } from '$lib/compute/reference/fused-cones-reference';
import { mergeScientificDatasetFiles, computeScientificTimeline, ingestDataset, prepareDataset, type PreparedDatasetWithTimeline } from '$lib/domain/dataset';
import * as helpers from '../../../tests/benchmarks/helpers/phase2-synthetic-cone';
import { APP_DEFAULT_PROJECTION_SETTINGS } from '$lib/application/app/projection';
import { computeGpuAlphaChain, computeGpuAlphaChainDirect, type GpuAlphaChainResult } from '$lib/domain/cones/gpu-alpha';

function buildStaticTownParityComparison(profile: string, gpu: any, cpu: any) {
    const origins = Math.min(gpu.overlapCandidateCounts.length, cpu.overlapCandidateCounts.length);
    const gpuStride = origins > 0 ? Math.floor(gpu.overlapCandidates.length / origins) : 0;
    const cpuStride = origins > 0 ? Math.floor(cpu.overlapCandidates.length / origins) : 0;
    let mismatchedOrigins = 0;
    let countsMaxAbs = 0;
    let comparedSlots = 0;
    let mismatchedSlots = 0;
    for (let i = 0; i < origins; i += 1) {
        const gpuCount = gpu.overlapCandidateCounts[i] ?? 0;
        const cpuCount = cpu.overlapCandidateCounts[i] ?? 0;
        const countDiff = Math.abs(gpuCount - cpuCount);
        if (countDiff > 0) mismatchedOrigins += 1;
        countsMaxAbs = Math.max(countsMaxAbs, countDiff);
        const sharedCount = Math.min(gpuCount, cpuCount);
        for (let k = 0; k < sharedCount; k += 1) {
            comparedSlots += 1;
            if ((gpu.overlapCandidates[i * gpuStride + k] ?? -1) !== (cpu.overlapCandidates[i * cpuStride + k] ?? -2)) {
                mismatchedSlots += 1;
            }
        }
    }
    return {
        profile,
        cityCount: origins,
        coneLengthGpuMeters: gpu.coneLengthMeters,
        coneLengthCpuMeters: cpu.coneLengthMeters,
        coneLengthDeltaMeters: Math.abs((gpu.coneLengthMeters ?? 0) - (cpu.coneLengthMeters ?? 0)),
        counts: {
            comparedOrigins: origins,
            mismatchedOrigins,
            maxAbs: countsMaxAbs,
            mismatchPercent: origins > 0 ? (mismatchedOrigins / origins) * 100 : 0,
        },
        candidates: {
            comparedSlots,
            mismatchedSlots,
            mismatchPercent: comparedSlots > 0 ? (mismatchedSlots / comparedSlots) * 100 : 0,
        },
    };
}

export async function runPhase2Engine(args: any, onProgress?: (run: any, progress?: { completedRuns: number; totalRuns: number }) => void): Promise<any> {
    const memoryNow = () => Number((performance as any).memory?.usedJSHeapSize ?? 0);
    const merged = mergeScientificDatasetFiles('synthetic-5000', args.syntheticFiles);
    const timeline = computeScientificTimeline(merged);
    const isParityBenchmark = args.benchmarkMode === 'parity';
    const subsetCityLimit = args.debugCityLimit > 0 ? Math.min(args.debugCityLimit, merged.cities.length) : isParityBenchmark ? 200 : args.debugWebgpuOnly ? 5000 : Math.min(5000, merged.cities.length);
    const selectedCities = merged.cities.slice(0, subsetCityLimit);
    const selectedCityCodes = new Set(selectedCities.map((city) => String(city.cityCode)));
    const selectedTransportNetwork = merged.transportNetwork.filter((edge) => selectedCityCodes.has(String(edge.cityCodeOri)) && selectedCityCodes.has(String(edge.cityCodeDes)));
    const yearlyRoadAlphaDegrees = Object.fromEntries(timeline.years.map((year) => [year, ((timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180) / Math.PI]));
    const sourceDataset = {
        datasetKey: 'synthetic-5000',
        cities: selectedCities.map((city) => ({
            code: String(city.cityCode),
            name: city.cityName,
            latitudeDegrees: city.latitude,
            longitudeDegrees: city.longitude,
            yearlyRoadAlphaDegrees,
        })),
        edges: selectedTransportNetwork.map((edge) => ({
            originCode: String(edge.cityCodeOri),
            destinationCode: String(edge.cityCodeDes),
        })),
    };
    const preparedDataset = prepareDataset(ingestDataset(sourceDataset));
    const cityCount = preparedDataset.cities.length;
    const edgeCount = preparedDataset.edges.length;
    const selectedYears = args.years.filter((year: number) => preparedDataset.yearValues.includes(year));

    // Détection portable : le pipeline WebGL2 a besoin d'un FBO RGBA32F renderable pour
    // les intersections. Si le GPU/context ne le permet pas (ex. iGPU Intel ancien), on
    // saute proprement le profil webgl2 au lieu de produire des résultats corrompus.
    const isWebgl2FloatFboRenderable = (width = 4, height = 4): boolean => {
        try {
            const probe = document.createElement('canvas');
            probe.width = width; probe.height = height;
            const gl = probe.getContext('webgl2');
            if (!gl) return false;
            const ext = gl.getExtension('EXT_color_buffer_float');
            if (!ext) return false;
            const tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, null);
            const fbo = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
            const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
            return status === gl.FRAMEBUFFER_COMPLETE;
        } catch {
            return false;
        }
    };
    const webgl2Supported = isWebgl2FloatFboRenderable();
    if (!webgl2Supported) {
        console.warn('[CAP] WebGL2 RGBA32F FBO non renderable sur ce GPU — profil webgl2 ignoré (résultats webgpu seuls).');
    }
    const runs = [] as any[];
    const comparisons = [] as any[];
    const staticTownParity = [] as any[];
    const skippedErrors: string[] = [];
    const cpuOracleCache = new Map<string, Float32Array>();
    let cachedStaticTown: any = null;
    // The edge-alpha phase is dataset-scoped (built once, like the static town):
    // per-year extraction is cheap, so the legacy per-run `buildAnnualSamples`
    // recomputation would inflate `pipelinePrepareMs`.
    let cachedEdgeAlphaPhase: { atlas: EdgeAlphaAtlas; phase: EdgeAlphaPhaseOutput } | null = null;
    let phasePrecomputeMs = -1;
    let atlasBuildMs = -1;
    let modeTableBuildMs = -1;
    let alphaPhaseComputeMs = -1;
    const gpuAlphaChainResults: Partial<Record<'webgl2' | 'webgpu', GpuAlphaChainResult>> = {};
    const gpuAlphaChainBuildMs: Partial<Record<'webgl2' | 'webgpu', number>> = {};
    let gpuAlphaChainMs = 0;
    const alphaChainModules: any[] = [];
    const alphaChainDisposers: any[] = [];
    const preparedDatasetWithTimeline: PreparedDatasetWithTimeline = { ...preparedDataset, scientificTimeline: timeline, scientificDataset: merged };
    const getEdgeAlphaPhase = (profile?: 'webgl2' | 'webgpu'): { atlas: EdgeAlphaAtlas; phase?: EdgeAlphaPhaseOutput } => {
        if (profile && gpuAlphaChainResults[profile]) {
            const r = gpuAlphaChainResults[profile]!;
            return { atlas: r.atlas, phase: r.phase };
        }
        if (!cachedEdgeAlphaPhase) {
            const t0 = performance.now();
            const atlas = buildEdgeAlphaAtlas(merged, preparedDataset, timeline, cachedStaticTown?.pairwiseTable);
            const t1 = performance.now();
            const modeTable: ModeAlphaTable = buildModeAlphaTable(timeline, atlas.modes);
            const t2 = performance.now();
            const phase = computeEdgeAlphaPhase(atlas, modeTable, timeline);
            const t3 = performance.now();
            atlasBuildMs = Math.round(t1 - t0);
            modeTableBuildMs = Math.round(t2 - t1);
            alphaPhaseComputeMs = Math.round(t3 - t2);
            phasePrecomputeMs = Math.round(t3 - t0);
            cachedEdgeAlphaPhase = { atlas, phase };
        }
        return cachedEdgeAlphaPhase;
    };
    const CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS = 1;
    const terrestrialModeCodes = new Set<number>((merged as any).transportModes.filter((mode: any) => mode.terrestrial).map((mode: any) => mode.code));
    const annualEdges = (merged as any).transportNetwork
        .map((edge: any) => ({
            originCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeOri)) ?? -1,
            destinationCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeDes)) ?? -1,
            transportModeCode: edge.transportModeCode,
            eYearBegin: edge.eYearBegin,
            eYearEnd: edge.eYearEnd,
        }))
        .filter((edge: any) => edge.originCityIndex >= 0 && edge.destinationCityIndex >= 0);
    let stopEarly = false;

    const enginePool: Partial<Record<'webgl2' | 'webgpu', { handle: any; engine: any; gl: WebGL2RenderingContext | null; canvas: HTMLCanvasElement }>> = {};
    const getEngine = async (profile: 'webgl2' | 'webgpu') => {
        const existing = enginePool[profile];
        if (existing) return existing;
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        document.body.appendChild(canvas);
        const gl = profile === 'webgl2' ? canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true }) : null;
        if (profile === 'webgl2' && !gl) throw new Error('WebGL2 context unavailable');
        canvas.addEventListener('webglcontextlost', (event) => {
            event.preventDefault();
            console.error(`[GPU-LOSS] WebGL2 context lost sur canvas benchmark (${profile})`);
        });
        let handle: any;
        let engine: any;
        if (profile === 'webgpu') {
            const rawHandle = await createRawWebGpuConeEngine({ requiredFeatures: ['timestamp-query'] });
            handle = { dispose: () => rawHandle.dispose() };
            engine = rawHandle.engine;
        } else {
            handle = await createBabylonEngine(profile, canvas);
            engine = new WebGl2ConeGpuEngine(handle.engine, gl!);
        }
        const engineProvidedStaticTown = !cachedStaticTown;
        const staticTown = cachedStaticTown ?? (await engine.computeStaticTown(preparedDataset, args.sectorCount, args.neighborLimit));
        if (!cachedStaticTown) cachedStaticTown = staticTown;
        if (args.benchmarkMode === 'parity') {
            // Compare each GPU engine's static-town selection to the CPU oracle:
            // parité candidats + counts + coneLength dérivé (principe dataset-fixed).
            const compared = engineProvidedStaticTown
                ? staticTown
                : (await engine.computeStaticTown(preparedDataset, args.sectorCount, args.neighborLimit));
            const cpuOracle = assembleStaticTownPrecompute(compared.datasetKey, compared.cityCount, args.sectorCount, args.neighborLimit, { cityNed2EcefMatrices: compared.cityNed2EcefMatrices });
            staticTownParity.push(buildStaticTownParityComparison(profile, compared, cpuOracle));
        }
        await engine.setStaticTownPrecompute(staticTown);
        const entry = { handle, engine, gl, canvas };
        enginePool[profile] = entry;
        return entry;
    };
    const disposeEngines = () => {
        for (const entry of Object.values(enginePool)) {
            if (!entry) continue;
            try { entry.engine?.disposeResources?.(); } catch { /* ignore */ }
            try { entry.handle?.dispose?.(); } catch { /* ignore */ }
            try { entry.canvas.remove(); } catch { /* ignore */ }
        }
    };

    // The cone length is fixed per dataset: derived from the preparation distances (static town).
    const firstEngine: BackendName = args.debugWebgpuOnly ? 'webgpu' : args.debugWebgl2Only ? 'webgl2' : webgl2Supported ? 'webgl2' : 'webgpu';
    await getEngine(firstEngine);
    args.coneLengths = [cachedStaticTown?.coneLengthMeters > 0 ? cachedStaticTown.coneLengthMeters : 3_000_000];

    // Construit la chaîne alpha GPU pour UN profil, sur le contexte (neuf) de ce profil.
    // Appelé paresseusement dans la boucle profil afin d'isoler chaque contexte GPU :
    // un iGPU faible ne doit pas porter les deux contextes WebGL2 + WebGPU simultanément.
    const buildAlphaChain = async (profile: 'webgl2' | 'webgpu'): Promise<void> => {
        // Purge la chaîne du profil précédent (références à un engine désormais disposé).
        for (const d of alphaChainDisposers) { try { d(); } catch {} }
        alphaChainDisposers.length = 0;
        alphaChainModules.length = 0;
        const tProfile = performance.now();
        try {
            if (profile === 'webgpu') {
                const { engine } = await getEngine('webgpu');
                const rawEngine = engine as any;
                const device: GPUDevice = rawEngine.device?._device ?? rawEngine.device?.device ?? rawEngine._device;
                if (!device) throw new Error('Cannot extract GPUDevice');
                const result = await computeGpuAlphaChainDirect('webgpu', preparedDatasetWithTimeline, device, cachedStaticTown?.pairwiseTable);
                gpuAlphaChainResults[profile] = result;
            } else {
                const { engine } = await getEngine('webgl2');
                const rawEngine = engine as any;
                const gl: WebGL2RenderingContext = rawEngine.gl;
                if (!gl) throw new Error('Cannot get WebGL2RenderingContext from engine');
                const savedFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
                const savedViewport = gl.getParameter(gl.VIEWPORT);
                const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
                const savedVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
                try {
                    const result = await computeGpuAlphaChainDirect('webgl2', preparedDatasetWithTimeline, gl, cachedStaticTown?.pairwiseTable);
                    gpuAlphaChainResults[profile] = result;
                } finally {
                    gl.bindFramebuffer(gl.FRAMEBUFFER, savedFbo);
                    gl.viewport(savedViewport[0], savedViewport[1], savedViewport[2], savedViewport[3]);
                    gl.useProgram(savedProgram);
                    gl.bindVertexArray(savedVao);
                }
            }
            gpuAlphaChainBuildMs[profile] = Math.round(performance.now() - tProfile);
        } catch (e) {
            skippedErrors.push(`gpu-alpha-chain-${profile}: ${e instanceof Error ? e.message : String(e)}`);
            gpuAlphaChainBuildMs[profile] = Math.round(performance.now() - tProfile);
        }
        gpuAlphaChainMs += gpuAlphaChainBuildMs[profile] ?? 0;
    };

    const totalRuns = (() => {
        let total = 0;
        for (const _r of args.restrictionModes as string[]) {
            for (const _y of selectedYears) {
                for (const _c of args.coneLengths as number[]) {
                    for (const profile of ['webgl2', 'webgpu'] as const) {
                        if (args.debugWebgpuOnly && profile === 'webgl2') continue;
                        total += 1;
                    }
                    if (isParityBenchmark) total += 1; // run CPU profile (oracle)
                }
            }
        }
        return total;
    })();
    const emitProgress = () => { if (onProgress && runs.length > 0) onProgress(runs[runs.length - 1], { completedRuns: runs.length, totalRuns }); };

    const compareSharedPrefix = (left: ArrayLike<number> | undefined | null, right: ArrayLike<number> | undefined | null, tolerance = 1e-5, relativeTolerance = 0) => {
        if (!left || !right) return { sampleCount: 0, mismatchCount: 0, maxAbs: 0, meanAbs: 0, stdDevAbs: 0, firstMismatchIndex: null };
        const sharedLength = Math.min(left.length, right.length);
        return helpers.compareNumericArrays(
            left instanceof Float32Array ? left.subarray(0, sharedLength) : new Float32Array(left as ArrayLike<number>).subarray(0, sharedLength),
            right instanceof Float32Array ? right.subarray(0, sharedLength) : new Float32Array(right as ArrayLike<number>).subarray(0, sharedLength),
            tolerance,
            { relativeTolerance },
        );
    };

    const measureMemory = () => ({ startBytes: memoryNow(), peakBytes: memoryNow(), endBytes: memoryNow(), deltaBytes: 0 });

    const runProfile = async (profile: 'webgl2' | 'webgpu', year: number, coneLengthMeters: number, restrictionMode: string) => {
        const encodedRestrictionMode = encodeFinalConeRestrictionMode(restrictionMode as any);
        const { engine, gl } = await getEngine(profile);
        // Après une perte de contexte GL, chaque appel WebGL échoue en INVALID_OPERATION et
        // produit des timings bidon : on abort immédiatement pour envoyer le run en skippedErrors.
        const assertContextAlive = () => {
            if (profile === 'webgl2' && gl?.isContextLost()) {
                throw new Error(`WebGL2 context lost pendant le run ${profile}@${year} — résultats invalides, run abandonné`);
            }
        };
        assertContextAlive();
        // Capacité matérielle : un iGPU faible rejette le texImage2D/FBO RGBA32F 360×cityCount.
        // On saute proprement le profil webgl2 pour ce run au lieu de produire un résultat corrompu
        // (qui empoisonnerait la comparaison et déstabiliserait le device webgpu partagé).
        if (profile === 'webgl2' && !isWebgl2FloatFboRenderable(args.azimuthSampleCount, cityCount)) {
            throw new Error(`webgl2: RGBA32F FBO ${args.azimuthSampleCount}×${cityCount} non renderable sur ce GPU — run ignoré (bascule webgpu en production)`);
        }
        try {
            const staticTown = cachedStaticTown;
            if (!staticTown) throw new Error(`No static town available for ${profile}`);
            const cityMatrices = packCityMatricesColumns(staticTown, cityCount);

            const timings = { pipelinePrepareMs: 0, curvesMs: 0, fusedConesMs: 0, finalConesMs: 0, gpuAlphaChainBuildMs: gpuAlphaChainBuildMs[profile] ?? 0, totalMs: 0 };
            const gpuTimings = { fusedConesGpuMs: -1, finalConesGpuMs: -1 };
            const gl2TimerExt = gl?.getExtension('EXT_disjoint_timer_query_webgl2') ?? null;
            const gl1TimerExt = gl2TimerExt ? null : (gl?.getExtension('EXT_disjoint_timer_query') ?? null);
            const timerApi = gl2TimerExt ?? gl1TimerExt;
            const measureGpuTime = async <T>(fn: () => Promise<T>): Promise<{ result: T; gpuMs: number }> => {
                if (!timerApi || !gl) {
                    const result = await fn();
                    return { result, gpuMs: -1 };
                }
                const timeElapsedTarget = (gl2TimerExt ?? gl1TimerExt!).TIME_ELAPSED_EXT;
                const createTimerQuery = () => (gl2TimerExt ? gl.createQuery() : gl1TimerExt!.createQueryEXT());
                const beginTimer = (query: WebGLQuery) => {
                    if (gl2TimerExt) gl.beginQuery(timeElapsedTarget, query);
                    else gl1TimerExt!.beginQueryEXT(timeElapsedTarget, query);
                };
                const endTimer = () => {
                    if (gl2TimerExt) gl.endQuery(timeElapsedTarget);
                    else gl1TimerExt!.endQueryEXT(timeElapsedTarget);
                };
                const queryResultAvailable = (query: WebGLQuery) => (gl2TimerExt ? gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) : gl1TimerExt!.getQueryObjectEXT(query, gl1TimerExt.QUERY_RESULT_AVAILABLE_EXT));
                const queryResultNs = (query: WebGLQuery) => (gl2TimerExt ? gl.getQueryParameter(query, gl.QUERY_RESULT) : gl1TimerExt!.getQueryObjectEXT(query, gl1TimerExt.QUERY_RESULT_EXT));
                const deleteTimerQuery = (query: WebGLQuery) => (gl2TimerExt ? gl.deleteQuery(query) : gl1TimerExt!.deleteQueryEXT(query));
                const query = createTimerQuery();
                beginTimer(query);
                const result = await fn();
                endTimer();
                let gpuNs = 0;
                for (let i = 0; i < 100; i++) {
                    if (queryResultAvailable(query)) {
                        gpuNs = queryResultNs(query);
                        break;
                    }
                    await new Promise((r) => setTimeout(r, 0));
                }
                deleteTimerQuery(query);
                return { result, gpuMs: gpuNs / 1e6 };
            };
            const memory = measureMemory();

            const pipelinePrepareStartedAt = performance.now();
            await engine.prepareFusedCones(cityCount, args.azimuthSampleCount, args.neighborLimit, { includeDebugMetadata: true });
            await engine.prepareFinalCones(cityCount, args.azimuthSampleCount);
            const { atlas, phase } = getEdgeAlphaPhase(profile);
            const dynamicTown = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline, year).get(year);
            if (!dynamicTown) throw new Error(`Missing dynamic town for year ${year}`);
            timings.pipelinePrepareMs = Math.round(performance.now() - pipelinePrepareStartedAt);

            const curvesStartedAt = performance.now();
            buildAnnualCurveSamplesForPreparedDataset(preparedDatasetWithTimeline, staticTown, year);
            timings.curvesMs = Math.round(performance.now() - curvesStartedAt);

            const fusedStartedAt = performance.now();
            const yearIndex = preparedDataset.yearValues.indexOf(year);
            const gpuResident = profile === 'webgpu' ? gpuAlphaChainResults.webgpu?.gpuResidentChain : undefined;
            const annualCones = gpuResident || !phase ? undefined : buildAnnualConeSamplesFromPhase(atlas, phase, yearIndex, cityCount);
            const fusedOutput = await engine.dispatchFusedCones(
                staticTown,
                dynamicTown,
                coneLengthMeters,
                annualCones,
                args.attenuationRadians,
                {
                    mode: 'native',
                    ...(gpuResident ? { gpuResidentAlphaChain: gpuResident, yearIndex } : {}),
                },
            );
            timings.fusedConesMs = Math.round(performance.now() - fusedStartedAt);
            assertContextAlive();

            if (profile === 'webgpu') {
                gpuTimings.fusedConesGpuMs = Math.round(fusedOutput.gpuTimingsMs ?? -1);
            } else {
                const { gpuMs: fusedConesGpuMs } = await measureGpuTime(() =>
                    engine.dispatchFusedCones(staticTown, dynamicTown, coneLengthMeters, annualCones, args.attenuationRadians, { mode: 'native' }));
                gpuTimings.fusedConesGpuMs = Math.round(fusedConesGpuMs);
            }

            const fusedConesData = fusedOutput.kind === 'native'
                ? await engine.readbackFusedCones(fusedOutput.fusedCones, cityCount, args.azimuthSampleCount)
                : fusedOutput.fusedCones;

            let cpuFusedCones: Float32Array | undefined;
            let cpuOracleMs = -1;
            let neighborsByCity: ReadonlyMap<number, readonly number[]> | undefined;
            if (args.benchmarkMode === 'parity') {
                const cpuKey = `${year}|${coneLengthMeters}`;
                cpuFusedCones = cpuOracleCache.get(cpuKey);
                neighborsByCity = buildNeighborsByCity(staticTown.overlapCandidates, staticTown.overlapCandidateCounts, args.neighborLimit);
                if (!cpuFusedCones) {
                    const cpuOracleStartedAt = performance.now();
                    const yearlySpeeds = timeline.yearlyData.get(year);
                    if (!yearlySpeeds) throw new Error(`Missing yearly speeds for year ${year}`);
                    cpuFusedCones = computeFusedConesReference({
                        cityMatrices: staticTown.cityNed2EcefMatrices,
                        neighborsByCity,
                        annualEdges,
                        terrestrialModeCodes,
                        year,
                        yearlySpeeds: { maxSpeed: yearlySpeeds.maxSpeed, modeSpeeds: yearlySpeeds.modeSpeeds, roadAlpha: yearlySpeeds.roadAlpha },
                        coneLengthMeters,
                        attenuationRadians: args.attenuationRadians,
                        azimuthSampleCount: args.azimuthSampleCount,
                    });
                    cpuOracleCache.set(cpuKey, cpuFusedCones);
                    cpuOracleMs = Math.round(performance.now() - cpuOracleStartedAt);
                }
            }

            const finalStartedAt = performance.now();
            const finalOutput = await engine.dispatchFinalCones(
                fusedOutput.kind === 'native' ? fusedOutput : (fusedConesData ? new Float32Array(fusedConesData) : undefined),
                new Float32Array(cityCount * args.azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS),
                cityMatrices,
                {
                    cityCount,
                    azimuthSampleCount: args.azimuthSampleCount,
                    restrictionMode: encodedRestrictionMode,
                    coneLengthMeters,
                    userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
                    projectionStart: 'none',
                    projectionEnd: 'none',
                    projectionPercent: 0,
                    projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
                    projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
                },
                { mode: 'native' },
            );
            timings.finalConesMs = Math.round(performance.now() - finalStartedAt);
            assertContextAlive();
            if (profile === 'webgpu') {
                gpuTimings.finalConesGpuMs = Math.round(finalOutput.gpuTimingsMs ?? -1);
            } else {
                const { gpuMs: finalConesGpuMs } = await measureGpuTime(() =>
                    engine.dispatchFinalCones(
                        fusedOutput.kind === 'native' ? fusedOutput : (fusedConesData ? new Float32Array(fusedConesData) : undefined),
                        new Float32Array(cityCount * args.azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS),
                        cityMatrices,
                        {
                            cityCount,
                            azimuthSampleCount: args.azimuthSampleCount,
                            restrictionMode: encodedRestrictionMode,
                            coneLengthMeters,
                            userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
                            projectionStart: 'none',
                            projectionEnd: 'none',
                            projectionPercent: 0,
                            projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
                            projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
                        },
                        { mode: 'native' },
                    ));
                gpuTimings.finalConesGpuMs = Math.round(finalConesGpuMs);
            }

            let descriptorBuildFloat32Ms = -1;
            let descriptorBuildNativeMs = -1;
            if (finalOutput.kind === 'float32') {
                const projectionConstants = {
                    projectionStart: 'none' as const,
                    projectionEnd: 'none' as const,
                    projectionPercent: 0,
                    projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
                    projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
                };
                const startFloat32 = performance.now();
                buildConeMeshDescriptorsFloat32(
                    finalOutput.finalConeGeometry,
                    finalOutput.finalConeUvs,
                    args.azimuthSampleCount,
                    cityCount,
                    preparedDataset.cities,
                    projectionConstants,
                );
                descriptorBuildFloat32Ms = Math.round(performance.now() - startFloat32);

                const mockNativeBuffer = { kind: 'native' as const, dataBuffer: {} as any, vertexCount: cityCount * args.azimuthSampleCount };
                const startNative = performance.now();
                buildNativeConeMeshDescriptors(
                    mockNativeBuffer,
                    mockNativeBuffer,
                    args.azimuthSampleCount,
                    cityCount,
                    preparedDataset.cities,
                    projectionConstants,
                );
                descriptorBuildNativeMs = Math.round(performance.now() - startNative);
            }

            timings.totalMs = timings.pipelinePrepareMs + timings.curvesMs + timings.fusedConesMs + timings.finalConesMs + timings.gpuAlphaChainBuildMs;

            memory.peakBytes = Math.max(memory.startBytes, memoryNow());
            memory.endBytes = memoryNow();
            memory.deltaBytes = memory.endBytes - memory.startBytes;

            return {
                run: {
                    year,
                    coneLengthMeters,
                    restrictionMode: restrictionMode as any,
                    profile,
                    algorithm: 'exhaustive',
                    stabilityLimit: 360,
                    stageDurations: timings,
                    fusedConesCount: fusedConesData ? fusedConesData.length : 0,
                    finalGeometryCount: finalOutput.kind === 'float32' ? finalOutput.finalConeGeometry.length : finalOutput.finalConeGeometry.vertexCount,
                    descriptorBuildFloat32Ms,
                    descriptorBuildNativeMs,
                    finalConesNativeMs: timings.finalConesMs,
                    cpuOracleMs,
                    gpuTimings,
                    memory,
                },
                fusedCones: fusedConesData,
                finalOutput,
                cpuFusedCones,
                cpuTraceInputs: args.benchmarkMode === 'parity' ? { cityMatrices: staticTown.cityNed2EcefMatrices, neighborsByCity } : undefined,
            };
        } finally {
            // Moteur persistant : resources libérées par disposeEngines() à la fin du benchmark.
        }
    };

    const runCpuProfile = async (year: number, coneLengthMeters: number, restrictionMode: string) => {
        const staticTown = cachedStaticTown;
        if (!staticTown) throw new Error('CPU profile requires a prior GPU run to obtain static town data');
        const timings = { pipelinePrepareMs: 0, curvesMs: 0, fusedConesMs: 0, finalConesMs: 0, gpuAlphaChainBuildMs: 0, totalMs: 0 };

        const fusedStartedAt = performance.now();
        const annualSamples = buildAnnualSamples({ preparedDataset, mergedDataset: merged, staticTown, timeline, year });
        const dynamicTown = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline, year).get(year);
        if (!dynamicTown) throw new Error(`Missing dynamic town for year ${year}`);
        const yearlySpeeds = timeline.yearlyData.get(year);
        if (!yearlySpeeds) throw new Error(`Missing yearly speeds for year ${year}`);
        const neighborsByCity = buildNeighborsByCity(staticTown.overlapCandidates, staticTown.overlapCandidateCounts, args.neighborLimit);
        const cpuFusedCones = computeFusedConesReference({
            cityMatrices: staticTown.cityNed2EcefMatrices,
            neighborsByCity,
            annualEdges,
            terrestrialModeCodes,
            year,
            yearlySpeeds: { maxSpeed: yearlySpeeds.maxSpeed, modeSpeeds: yearlySpeeds.modeSpeeds, roadAlpha: yearlySpeeds.roadAlpha },
            coneLengthMeters,
            attenuationRadians: args.attenuationRadians,
            azimuthSampleCount: args.azimuthSampleCount,
        });
        timings.fusedConesMs = Math.round(performance.now() - fusedStartedAt);
        timings.totalMs = timings.pipelinePrepareMs + timings.curvesMs + timings.fusedConesMs + timings.finalConesMs + timings.gpuAlphaChainBuildMs;
        cpuOracleCache.set(`${year}|${coneLengthMeters}`, cpuFusedCones);

        return {
                run: {
                    year,
                    coneLengthMeters,
                    restrictionMode: restrictionMode as any,
                    profile: 'cpu',
                    algorithm: 'exhaustive',
                    stabilityLimit: 360,
                    stageDurations: timings,
                    fusedConesCount: cpuFusedCones.length,
                    finalGeometryCount: 0,
                    descriptorBuildFloat32Ms: -1,
                    descriptorBuildNativeMs: -1,
                    finalConesNativeMs: -1,
                    cpuOracleMs: timings.fusedConesMs,
                    gpuTimings: { fusedConesGpuMs: -1, finalConesGpuMs: -1 },
                memory: { startBytes: 0, peakBytes: 0, endBytes: 0, deltaBytes: 0 },
            },
            fusedCones: cpuFusedCones,
        };
    };

    const recordsByProfile: any = { webgl2: new Map(), webgpu: new Map(), cpu: new Map() };
    const comboKeys: string[] = [];
    for (const restrictionMode of args.restrictionModes as string[]) {
        for (const year of selectedYears) {
            for (const coneLengthMeters of args.coneLengths as number[]) {
                comboKeys.push(`${restrictionMode}|${year}|${coneLengthMeters}`);
            }
        }
    }

    const profilesToRun: ('webgl2' | 'webgpu')[] = (['webgl2', 'webgpu'] as const).filter((p) => {
        if (args.debugWebgpuOnly && p === 'webgl2') return false;
        if (args.debugWebgl2Only && p === 'webgpu') return false;
        if (!webgl2Supported && p === 'webgl2') {
            if (!skippedErrors.some((e) => e.startsWith('webgl2: skipped'))) {
                skippedErrors.push('webgl2: skipped — RGBA32F FBO non renderable sur ce GPU (capacité matérielle)');
            }
            return false;
        }
        return true;
    });

    // Profil externe : un profil à la fois, contexte GPU intégralement régénéré puis libéré.
    // Évite de maintenir WebGL2 + WebGPU simultanément (pression mémoire/contextuelle fatale sur iGPU).
    for (const profile of profilesToRun) {
        if (stopEarly) break;
        await buildAlphaChain(profile);
        for (const restrictionMode of args.restrictionModes as string[]) {
            if (stopEarly) break;
            for (const year of selectedYears) {
                if (stopEarly) break;
                for (const coneLengthMeters of args.coneLengths as number[]) {
                    if (stopEarly) break;
                    console.log(`Running ${args.benchmarkMode} benchmark: profile=${profile} restriction=${restrictionMode}, year=${year}, coneLength=${coneLengthMeters}`);
                    try {
                        const { run, fusedCones, finalOutput, cpuFusedCones, cpuTraceInputs } = await runProfile(profile, year, coneLengthMeters, restrictionMode);
                        runs.push(run);
                        emitProgress(); // <--- Heartbeat
                        recordsByProfile[profile].set(`${restrictionMode}|${year}|${coneLengthMeters}`, { algorithm: 'exhaustive', stabilityLimit: 360, restrictionMode, fusedCones, finalOutput, cpuFusedCones, cpuTraceInputs });
                        if (args.debugMaxRuns > 0 && runs.length >= args.debugMaxRuns) stopEarly = true;
                    } catch (error) {
                        const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
                        const skipKey = `${profile}/exhaustive/SL360`;
                        // Déduplique les skips webgl2 (capacité matérielle) pour ne pas noyer le rapport.
                        if (profile === 'webgl2' && skippedErrors.some((e) => e.startsWith(skipKey))) {
                            if (args.debugWebgpuFailures && profile === 'webgpu') throw error;
                            continue;
                        }
                        skippedErrors.push(`${skipKey} @ ${year}: ${message}`);
                        if (args.debugWebgpuFailures && profile === 'webgpu') throw error;
                    }
                    if (stopEarly) break;
                }
                if (stopEarly) break;
            }
            if (stopEarly) break;
        }
        // Libère le contexte GPU de CE profil avant de passer à l'autre.
        disposeEngines();
    }

    for (const comboKey of comboKeys) {
        if (stopEarly) break;
        const [restrictionMode, yearStr, coneLengthStr] = comboKey.split('|');
        const year = Number(yearStr);
        const coneLengthMeters = Number(coneLengthStr);
        if (args.benchmarkMode === 'parity' && cachedStaticTown) {
            try {
                const { run, fusedCones } = await runCpuProfile(year, coneLengthMeters, restrictionMode);
                runs.push(run);
                emitProgress(); // <--- Heartbeat
                recordsByProfile.cpu.set(comboKey, { algorithm: 'exhaustive', stabilityLimit: 360, restrictionMode, fusedCones, finalOutput: undefined, cpuFusedCones: fusedCones, cpuTraceInputs: undefined });
            } catch (error) {
                const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
                skippedErrors.push(`cpu/exhaustive/SL360 @ ${year}: ${message}`);
            }
        }
    }

    if (args.benchmarkMode === 'parity') {
        for (const comboKey of comboKeys) {
            const [restrictionMode, yearStr, coneLengthStr] = comboKey.split('|');
            const year = Number(yearStr);
            const coneLengthMeters = Number(coneLengthStr);
            for (const profile of ['webgl2', 'webgpu'] as const) {
                if (!webgl2Supported && profile === 'webgl2') continue;
                const profileRec = recordsByProfile[profile].get(comboKey);
                const cpuRec = recordsByProfile.cpu.get(comboKey);
                if (!profileRec || !cpuRec) continue;
                if (!cpuRec.cpuFusedCones) continue;
                const record = {
                    algorithm: 'exhaustive',
                    fusedCones: profileRec.fusedCones,
                    cpuFusedCones: cpuRec.cpuFusedCones,
                    cpuTraceInputs: profileRec.cpuTraceInputs,
                    finalOutput: profileRec.finalOutput,
                } as any;
                const stats = compareSharedPrefix(record.cpuFusedCones, record.fusedCones, CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS, 1e-6);
                const debugParitySample = { stats, rimStats: null as any, tConeStats: null as any, firstMismatch: null as any };
                if (record.cpuFusedCones && record.fusedCones) {
                    const sharedLength = Math.min(record.cpuFusedCones.length, record.fusedCones.length);
                    const rimLeft = new Float32Array(sharedLength / 4 * 3);
                    const rimRight = new Float32Array(sharedLength / 4 * 3);
                    const tcLeft = new Float32Array(sharedLength / 4);
                    const tcRight = new Float32Array(sharedLength / 4);
                    for (let i = 0; i < sharedLength / 4; i += 1) {
                        rimLeft.set(record.cpuFusedCones.slice(i * 4, i * 4 + 3), i * 3);
                        rimRight.set(record.fusedCones.slice(i * 4, i * 4 + 3), i * 3);
                        tcLeft[i] = record.cpuFusedCones[i * 4 + 3];
                        tcRight[i] = record.fusedCones[i * 4 + 3];
                    }
                    debugParitySample.rimStats = helpers.compareNumericArrays(rimLeft, rimRight, CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS, { relativeTolerance: 1e-6 });
                    debugParitySample.tConeStats = helpers.compareNumericArrays(tcLeft, tcRight, CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS, { relativeTolerance: 1e-6 });
                    for (let i = 0; i < sharedLength; i += 1) {
                        if (Math.abs((record.cpuFusedCones[i] ?? 0) - (record.fusedCones[i] ?? 0)) > CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS) {
                            const city = Math.floor(Math.floor(i / 4) / args.azimuthSampleCount);
                            const sample = Math.floor(i / 4) % args.azimuthSampleCount;
                            const channel = i % 4;
                            debugParitySample.firstMismatch = { index: i, city, sample, channel, cpu: record.cpuFusedCones[i], gpu: record.fusedCones[i] };
                            break;
                        }
                    }
                    if (profile === 'webgl2' && record.algorithm === 'exhaustive' && debugParitySample.tConeStats?.mismatchCount && !(globalThis as any).__coneTraceDumped) {
                        (globalThis as any).__coneTraceDumped = true;
                        const targetRay = debugParitySample.tConeStats.firstMismatchIndex;
                        const yearlySpeeds = timeline.yearlyData.get(year);
                        const trace: any[] = [];
                        const cpuTraced = computeFusedConesReference({
                            cityMatrices: record.cpuTraceInputs.cityMatrices,
                            neighborsByCity: record.cpuTraceInputs.neighborsByCity,
                            annualEdges,
                            terrestrialModeCodes,
                            year,
                            yearlySpeeds: { maxSpeed: yearlySpeeds!.maxSpeed, modeSpeeds: yearlySpeeds!.modeSpeeds, roadAlpha: yearlySpeeds!.roadAlpha },
                            coneLengthMeters,
                            attenuationRadians: args.attenuationRadians,
                            azimuthSampleCount: args.azimuthSampleCount,
                            debugCandidateTrace: (rayIndex: number, candidate: any) => {
                                if (rayIndex === targetRay) trace.push({ ...candidate });
                            },
                        } as any);
                        (globalThis as any).__coneTrace = {
                            targetRay,
                            city: Math.floor(targetRay / args.azimuthSampleCount),
                            sample: targetRay % args.azimuthSampleCount,
                            cpuTCone: cpuTraced[targetRay * 4 + 3],
                            gpuTCone: record.fusedCones[targetRay * 4 + 3],
                            traceCount: trace.length,
                            hits: trace.filter((t: any) => t.distance > 0).slice(0, 8),
                            bestHits: trace.filter((t: any) => t.accepted).slice(-3),
                        };
                    }
                }
                comparisons.push({ kind: 'cpu', stage: 'fused-cones', year, coneLengthMeters, restrictionMode, profile: 'cpu', otherProfile: profile, algorithm: 'exhaustive', otherAlgorithm: 'exhaustive', stabilityLimit: 360, otherStabilityLimit: 360, stats, debugParitySample, candidateTrace: (globalThis as any).__coneTrace ?? undefined });
            }
            const w = recordsByProfile.webgl2.get(comboKey);
            const g = recordsByProfile.webgpu.get(comboKey);
            if (w && g) {
                comparisons.push({ kind: 'profile', stage: 'fused-cones', year, coneLengthMeters, restrictionMode, profile: 'webgl2', otherProfile: 'webgpu', algorithm: 'exhaustive', otherAlgorithm: 'exhaustive', stabilityLimit: 360, otherStabilityLimit: 360, stats: compareSharedPrefix(w.fusedCones, g.fusedCones) });
                comparisons.push({ kind: 'profile', stage: 'final-cones', year, coneLengthMeters, restrictionMode, profile: 'webgl2', otherProfile: 'webgpu', algorithm: 'exhaustive', otherAlgorithm: 'exhaustive', stabilityLimit: 360, otherStabilityLimit: 360, stats: compareSharedPrefix(w.finalOutput?.finalConeGeometry, g.finalOutput?.finalConeGeometry) });
            }
        }
    }

    // ── GPU alpha chain parity (②+④+⑤ vs CPU oracle, direct comparison) ──
    let gpuAlphaChainParity: { webgpu?: { azimuthMismatches: number; alphaMismatches: number; destMismatches: number; maxAzimuthDiff: number; maxAlphaDiff: number; phaseLengthCpu: number; phaseLengthGpu: number }; webgl2?: { azimuthMismatches: number; alphaMismatches: number; destMismatches: number; maxAzimuthDiff: number; maxAlphaDiff: number; phaseLengthCpu: number; phaseLengthGpu: number } } | null = null;
    if (isParityBenchmark) {
        const cpuOracle = getEdgeAlphaPhase();
        if (!cpuOracle.phase) throw new Error('CPU oracle phase missing');
        const parityRecord: Record<string, { azimuthMismatches: number; alphaMismatches: number; destMismatches: number; maxAzimuthDiff: number; maxAlphaDiff: number; phaseLengthCpu: number; phaseLengthGpu: number }> = {};
        for (const profile of ['webgpu', 'webgl2'] as const) {
            const gpuResult = gpuAlphaChainResults[profile];
            if (!gpuResult?.phase) continue;
            const cpuLen = cpuOracle.phase.edgeAzimuthRadians.length;
            const gpuLen = gpuResult.phase.edgeAzimuthRadians.length;
            const len = Math.max(cpuLen, gpuLen);
            let azimuthMismatches = 0;
            let alphaMismatches = 0;
            let destMismatches = 0;
            let maxAzimuthDiff = 0;
            let maxAlphaDiff = 0;
            for (let i = 0; i < len; i++) {
                const aDiff = Math.abs((gpuResult.phase.edgeAzimuthRadians[i] ?? 0) - (cpuOracle.phase.edgeAzimuthRadians[i] ?? 0));
                if (aDiff > 1e-4) azimuthMismatches++;
                maxAzimuthDiff = Math.max(maxAzimuthDiff, aDiff);
                const alphaDiff = Math.abs((gpuResult.phase.edgeAlphaRadians[i] ?? 0) - (cpuOracle.phase.edgeAlphaRadians[i] ?? 0));
                if (alphaDiff > 1e-4) alphaMismatches++;
                maxAlphaDiff = Math.max(maxAlphaDiff, alphaDiff);
                if ((gpuResult.phase.edgeDestinationCityIndexes[i] ?? 0) !== (cpuOracle.phase.edgeDestinationCityIndexes[i] ?? 0)) destMismatches++;
            }
            parityRecord[profile] = { azimuthMismatches, alphaMismatches, destMismatches, maxAzimuthDiff, maxAlphaDiff, phaseLengthCpu: cpuLen, phaseLengthGpu: gpuLen };
            // Diagnostic: dump first 10 mismatched alpha values into report
            const alphaSamples: Array<{i:number; cpuA:number; gpuA:number; cpuAz:number; gpuAz:number; diff:number}> = [];
            for (let i = 0; i < len && alphaSamples.length < 10; i++) {
                const cpuA = cpuOracle.phase.edgeAlphaRadians[i] ?? 0;
                const gpuA = gpuResult.phase.edgeAlphaRadians[i] ?? 0;
                const cpuAz = cpuOracle.phase.edgeAzimuthRadians[i] ?? 0;
                const gpuAz = gpuResult.phase.edgeAzimuthRadians[i] ?? 0;
                const d = Math.abs(gpuA - cpuA);
                if (d > 1e-4) alphaSamples.push({ i, cpuA, gpuA, cpuAz, gpuAz, diff: d });
            }
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (parityRecord[profile] as any).alphaSamples = alphaSamples;
            // Diagnostic: dump modeAlphaTable info
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (parityRecord[profile] as any).modeTableInfo = {
                denseModeCount: gpuResult.modeTable.denseModeCount,
                yearCount: gpuResult.modeTable.yearCount,
                tableLength: gpuResult.modeTable.table.length,
                firstValues: Array.from(gpuResult.modeTable.table.slice(0, 16)),
                terrestrialModeBits: gpuResult.atlas.modes.terrestrialModeBits,
                modeCount: gpuResult.atlas.modes.modeCount,
                codeByDenseIndex: Array.from(gpuResult.atlas.modes.codeByDenseIndex.slice(0, 8)),
                cpuModeTableFirstValues: Array.from(cpuOracle.atlas?.modes ? (() => { const mt = buildModeAlphaTable(timeline, cpuOracle.atlas.modes); return mt.table.slice(0, 16); })() : []),
                cpuDenseModeCount: cpuOracle.atlas?.modes?.modeCount,
                cpuTerrestrialModeBits: cpuOracle.atlas?.modes?.terrestrialModeBits,
                cpuCodeByDenseIndex: Array.from(cpuOracle.atlas?.modes?.codeByDenseIndex?.slice(0, 8) ?? []),
            };
            comparisons.push({
                kind: 'cpu', stage: 'gpu-alpha-chain', year: 0, coneLengthMeters: 0,
                restrictionMode: 'all', profile: 'cpu', otherProfile: profile,
                algorithm: 'alpha-chain', otherAlgorithm: 'alpha-chain',
                stabilityLimit: 0, otherStabilityLimit: 0,
                stats: { sampleCount: cpuLen, mismatchCount: azimuthMismatches + alphaMismatches + destMismatches, maxAbs: Math.max(maxAzimuthDiff, maxAlphaDiff), meanAbs: 0, stdDevAbs: 0, firstMismatchIndex: null },
            });
        }
        gpuAlphaChainParity = Object.keys(parityRecord).length > 0 ? parityRecord as any : null;
    }

    disposeEngines();

    const report = {
        benchmarkMode: args.benchmarkMode,
        cityCount,
        edgeCount,
        phasePrecomputeMs,
        atlasBuildMs,
        modeTableBuildMs,
        alphaPhaseComputeMs,
        gpuAlphaChainParity,
        gpuAlphaChainMs,
        webgl2ModeAlphaTexDiag: (globalThis as any).__webgl2ModeAlphaTexDiag ?? null,
        webgl2DrawDiag: (globalThis as any).__webgl2DrawDiag ?? null,
        gpuAlphaChainBuildMs,
        yearCount: preparedDataset.yearValues.length,
        years: selectedYears,
        azimuthSampleCount: args.azimuthSampleCount,
        sectorCount: args.sectorCount,
        neighborLimit: args.neighborLimit,
        coneLengths: [...args.coneLengths],
        attenuationRadians: args.attenuationRadians,
        restrictionModes: args.restrictionModes,
        generatedAtIso: args.generatedAtIso,
        runs,
        skippedErrors,
        staticTownParity,
        durationMeasurements: helpers.flattenDurations(runs),
        comparisons,
        durationSummary: helpers.groupDurations(runs),
        comparisonSummary: helpers.groupComparisons(comparisons),
    };

    if (report.runs.length === 0) {
        throw new Error(`No benchmark runs recorded. First skip: ${skippedErrors[0] ?? 'unknown'}`);
    }

    return {
        ...report,
        profileDeltaSummary: helpers.groupProfileDurationDeltas(report.runs),
    };
}
