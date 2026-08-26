// ... (imports inchangés)
import { createBabylonEngine, createBabylonEngineOnContext } from '$lib/compute/backends/engine-factory';
import { createGpuContext, destroyGpuContext, type GpuContext } from '$lib/compute/backends/gpu-context';
import { createRawWebGpuConeEngine } from '$lib/compute/backends/raw-cone-runtime';
import { WebGl2ConeGpuEngine } from '$lib/compute/backends/webgl2-cone-runtime';
import { WebGpuConeGpuEngine } from '$lib/compute/backends/webgpu-cone-runtime';
import { packCityMatricesColumns } from '$lib/compute/shared/final-cone-geometry';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import { APP_GLOBE_RADIUS } from '$lib/application/app/geometry';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import { buildAnnualSamples, buildAnnualConeSamplesFromPhase, buildAnnualCurveSamplesForPreparedDataset, buildEdgeAlphaAtlas, buildModeAlphaTable, computeDynamicTownPrecompute, computeEdgeAlphaPhase, type AnnualSamples, type EdgeAlphaAtlas, type EdgeAlphaPhaseOutput, type ModeAlphaTable } from '$lib/domain/topology';
import { assembleStaticTownPrecompute } from '$lib/domain/topology/static-town/assembly';
import { buildConeMeshDescriptors as buildConeMeshDescriptorsFloat32, buildNativeConeMeshDescriptors } from '$lib/application/app/cone-finalization';
import { computeFusedConesReference, computeFusedConesFromGpuBuffers, buildNeighborsByCity } from '$lib/compute/reference/fused-cones-reference';
import { mergeScientificDatasetFiles, computeScientificTimeline, ingestDataset, prepareDataset, type PreparedDatasetWithTimeline } from '$lib/domain/dataset';
import * as helpers from '../../../tests/benchmarks/helpers/phase2-synthetic-cone';
import { APP_DEFAULT_PROJECTION_SETTINGS } from '$lib/application/app/projection';
import { computeConeYear } from '$lib/shrivelingCore/internal/compute/cone-year-pipeline';
import { computeGpuAlphaChain, computeGpuAlphaChainDirect, type GpuAlphaChainResult } from '$lib/domain/cones/gpu-alpha';
import { buildPairwiseTableFromMatrices } from '$lib/domain/topology/static-town/pair-metrics';
import { buildAnnualConeLinks } from '$lib/domain/topology/dynamic-town/lookups';

// ── CPU reference: NED→ECEF matrices from city lat/lon (mirrors WGSL kernel) ──
function computeNed2EcefMatricesFromLatLon(
    cities: readonly { longitudeRadians: number; latitudeRadians: number }[],
    earthRadius: number,
): Float32Array {
    const cityCount = cities.length;
    const matrices = new Float32Array(cityCount * 16);
    for (let i = 0; i < cityCount; i += 1) {
        const lon = cities[i].longitudeRadians;
        const lat = cities[i].latitudeRadians;
        const cosLat = Math.cos(lat);
        const sinLat = Math.sin(lat);
        const cosLon = Math.cos(lon);
        const sinLon = Math.sin(lon);
        const base = i * 16;
        // North = normalize(vec3(-sin(lat)*cos(lon), -sin(lat)*sin(lon), cos(lat)))
        const nnx = -sinLat * cosLon;
        const nny = -sinLat * sinLon;
        const nnz = cosLat;
        const nLen = Math.hypot(nnx, nny, nnz) || 1e-10;
        matrices[base + 0] = nnx / nLen;
        matrices[base + 1] = nny / nLen;
        matrices[base + 2] = nnz / nLen;
        matrices[base + 3] = 0;
        // East = normalize(vec3(-sin(lon), cos(lon), 0))
        const eLen = Math.hypot(-sinLon, cosLon) || 1e-10;
        matrices[base + 4] = -sinLon / eLen;
        matrices[base + 5] = cosLon / eLen;
        matrices[base + 6] = 0;
        matrices[base + 7] = 0;
        // Down = normalize(vec3(-cos(lat)*cos(lon), -cos(lat)*sin(lon), -sin(lat)))
        const dnx = -cosLat * cosLon;
        const dny = -cosLat * sinLon;
        const dnz = -sinLat;
        const dLen = Math.hypot(dnx, dny, dnz) || 1e-10;
        matrices[base + 8] = dnx / dLen;
        matrices[base + 9] = dny / dLen;
        matrices[base + 10] = dnz / dLen;
        matrices[base + 11] = 0;
        // Summit = vec3(R*cos(lat)*cos(lon), R*sin(lat), R*cos(lat)*sin(lon))
        matrices[base + 12] = earthRadius * cosLat * cosLon;
        matrices[base + 13] = earthRadius * sinLat;
        matrices[base + 14] = earthRadius * cosLat * sinLon;
        matrices[base + 15] = 1;
    }
    return matrices;
}

function buildStaticTownParityComparison(profile: string, gpu: any, cpu: any, cpuRefMatrices?: Float32Array, cpuRefPairwise?: ReturnType<typeof buildPairwiseTableFromMatrices>) {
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

    // ── Matrix comparison: GPU vs CPU reference computed from lat/lon ──
    let matrixParity: any = null;
    if (cpuRefMatrices && gpu.cityNed2EcefMatrices) {
        const gpuMat = gpu.cityNed2EcefMatrices;
        const len = Math.min(gpuMat.length, cpuRefMatrices.length);
        matrixParity = helpers.compareNumericArrays(
            cpuRefMatrices.subarray(0, len),
            gpuMat instanceof Float32Array ? gpuMat.subarray(0, len) : new Float32Array(gpuMat).subarray(0, len),
            1e-3,
            { relativeTolerance: 1e-6 },
        );
    }

    // ── Pairwise table comparison: GPU vs CPU buildPairwiseTableFromMatrices ──
    let pairwiseParity: any = null;
    if (cpuRefPairwise && gpu.pairwiseTable) {
        const gpuAz = gpu.pairwiseTable.azimuthBits;
        const cpuAz = cpuRefPairwise.azimuthBits;
        const azLen = Math.min(gpuAz.length, cpuAz.length);
        let azMismatches = 0;
        for (let i = 0; i < azLen; i += 1) {
            if ((gpuAz[i] ?? 0) !== (cpuAz[i] ?? 0)) azMismatches += 1;
        }
        const gpuDist = gpu.pairwiseTable.distanceRadians;
        const cpuDist = cpuRefPairwise.distanceRadians;
        const distLen = Math.min(gpuDist.length, cpuDist.length);
        const distStats = helpers.compareNumericArrays(
            cpuDist.subarray(0, distLen),
            gpuDist instanceof Float32Array ? gpuDist.subarray(0, distLen) : new Float32Array(gpuDist).subarray(0, distLen),
            1e-5,
            { relativeTolerance: 1e-6 },
        );
        pairwiseParity = {
            azimuthMismatches: azMismatches,
            azimuthSamples: azLen,
            azimuthMismatchPercent: azLen > 0 ? (azMismatches / azLen) * 100 : 0,
            distanceMaxAbs: distStats.maxAbs,
            distanceMeanAbs: distStats.meanAbs,
            distanceMismatches: distStats.mismatchCount,
            distanceSamples: distStats.sampleCount,
        };
    }

    return {
        profile,
        cityCount: origins,
        fallbackUsed: gpu.fallbackUsed ?? false,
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
        matrixParity,
        pairwiseParity,
    };
}

export async function runPhase2Engine(args: any, onProgress?: (run: any, progress?: { completedRuns: number; totalRuns: number }) => void): Promise<any> {
    const memoryNow = () => Number((performance as any).memory?.usedJSHeapSize ?? 0);
    const datasetKey = args.benchmarkMode === 'parity' ? 'synthetic-200' : 'synthetic-5000';
    const merged = mergeScientificDatasetFiles(datasetKey, args.syntheticFiles);
    const timeline = computeScientificTimeline(merged);
    const isParityBenchmark = args.benchmarkMode === 'parity';
    const subsetCityLimit = args.debugCityLimit > 0 ? Math.min(args.debugCityLimit, merged.cities.length) : isParityBenchmark ? 200 : Math.min(5000, merged.cities.length);
    const selectedCities = merged.cities.slice(0, subsetCityLimit);
    const selectedCityCodes = new Set(selectedCities.map((city) => String(city.cityCode)));
    const selectedTransportNetwork = merged.transportNetwork.filter((edge) => selectedCityCodes.has(String(edge.cityCodeOri)) && selectedCityCodes.has(String(edge.cityCodeDes)));
    const yearlyRoadAlphaDegrees = Object.fromEntries(timeline.years.map((year) => [year, ((timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180) / Math.PI]));
    const sourceDataset = {
        datasetKey,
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

    const enginePool: Partial<Record<'webgl2' | 'webgpu', { handle: any; engine: any; context: GpuContext; canvas: HTMLCanvasElement; contextState: { lost: boolean } }>> = {};
    const MAX_WEBGL2_RETRIES = 2;
    const getEngine = async (profile: 'webgl2' | 'webgpu') => {
        const existing = enginePool[profile];
        if (existing) return existing;
        for (let attempt = 0; attempt <= MAX_WEBGL2_RETRIES; attempt += 1) {
            const canvas = document.createElement('canvas');
            canvas.width = 64;
            canvas.height = 64;
            document.body.appendChild(canvas);
            
            // Create GPU context explicitly (WebGPU device or WebGL2 context)
            const context = await createGpuContext(profile, canvas, { requiredFeatures: ['timestamp-query'] });
            
            const contextState = { lost: false };
            const onContextLost = (event: Event) => {
                (event as WebGLContextEvent).preventDefault();
                contextState.lost = true;
                console.error(`[GPU-LOSS] WebGL2 context lost sur canvas benchmark (${profile})`);
            };
            if (profile === 'webgl2') {
                canvas.addEventListener('webglcontextlost', onContextLost);
            }
            
            let handle: any;
            let engine: any;
            if (profile === 'webgpu') {
                // Use raw WebGPU engine for compute (bypasses Babylon for compute)
                const rawHandle = await createRawWebGpuConeEngine({ requiredFeatures: ['timestamp-query'] });
                handle = { dispose: () => rawHandle.dispose() };
                engine = rawHandle.engine;
            } else {
                // Use Babylon engine on EXTERNAL WebGL2 context
                handle = await createBabylonEngineOnContext(profile, context);
                engine = new WebGl2ConeGpuEngine(handle.engine, context.gl!);
            }
            const engineProvidedStaticTown = !cachedStaticTown;
            const staticTown = cachedStaticTown ?? (await engine.computeStaticTown(preparedDataset, args.sectorCount, args.neighborLimit));
            if (!cachedStaticTown) cachedStaticTown = staticTown;
            if (args.benchmarkMode === 'parity') {
                // Compare each GPU engine's static-town selection to the CPU oracle:
                // parité candidats + counts + coneLength dérivé (principe dataset-fixed).
                // Use the same pairwiseTable as the GPU to ensure parity (same algorithm: ECEF cross/dot products).
                const compared = engineProvidedStaticTown
                    ? staticTown
                    : (await engine.computeStaticTown(preparedDataset, args.sectorCount, args.neighborLimit));
                const cpuOracle = assembleStaticTownPrecompute(compared.datasetKey, compared.cityCount, args.sectorCount, args.neighborLimit, { pairwiseTable: compared.pairwiseTable });
                // CPU reference matrices computed independently from city lat/lon (mirrors WGSL kernel)
                const cpuRefMatrices = computeNed2EcefMatricesFromLatLon(preparedDataset.cities, EARTH_RADIUS_METERS);
                // CPU reference pairwise table computed from the CPU matrices
                const cpuRefPairwise = buildPairwiseTableFromMatrices(cpuRefMatrices, compared.cityCount);
                staticTownParity.push(buildStaticTownParityComparison(profile, compared, cpuOracle, cpuRefMatrices, cpuRefPairwise));
                // Also push matrix + pairwise parity into comparisons for the main parity table
                const stp = staticTownParity[staticTownParity.length - 1] as any;
                if (stp.matrixParity) {
                    comparisons.push({
                        kind: 'cpu', stage: 'matrix-parity', year: 0, coneLengthMeters: 0, restrictionMode: '',
                        profile: 'cpu', otherProfile: profile,
                        algorithm: 'static-town', otherAlgorithm: 'static-town',
                        stabilityLimit: 0, otherStabilityLimit: 0,
                        stats: stp.matrixParity,
                    });
                }
                if (stp.pairwiseParity) {
                    const pp = stp.pairwiseParity;
                    // Normalize to standard comparison stats shape (distance is the continuous part)
                    comparisons.push({
                        kind: 'cpu', stage: 'pairwise-parity', year: 0, coneLengthMeters: 0, restrictionMode: '',
                        profile: 'cpu', otherProfile: profile,
                        algorithm: 'static-town', otherAlgorithm: 'static-town',
                        stabilityLimit: 0, otherStabilityLimit: 0,
                        stats: {
                            maxAbs: pp.distanceMaxAbs,
                            meanAbs: pp.distanceMeanAbs,
                            mismatchCount: pp.distanceMismatches + pp.azimuthMismatches,
                            sampleCount: pp.distanceSamples + pp.azimuthSamples,
                            stdDevAbs: 0,
                        },
                    });
                }
            }
            await engine.setStaticTownPrecompute(staticTown);
            // Vérifie le contexte APRÈS computeStaticTown : le context lost arrive pendant
            // le 1er dispatch GPU lourd (iGPU saturée), pas pendant les runs qui suivent.
            const contextLost = profile === 'webgl2' && (contextState.lost || context.gl?.isContextLost());
            if (contextLost) {
                console.error(`[GPU-LOSS] WebGL2 context lost pendant computeStaticTown (${profile}), attempt ${attempt + 1}/${MAX_WEBGL2_RETRIES + 1}`);
                if (attempt < MAX_WEBGL2_RETRIES) {
                    // Libère le contexte défectueux et tente de créer un nouveau contexte.
                    handle?.dispose?.();
                    canvas.removeEventListener('webglcontextlost', onContextLost);
                    document.body.removeChild(canvas);
                    await destroyGpuContext(context);
                    continue;
                }
                contextState.lost = true;
            }
            const entry = { handle, engine, context, canvas, contextState };
            enginePool[profile] = entry;
            return entry;
        }
        throw new Error(`WebGL2 context lost after ${MAX_WEBGL2_RETRIES + 1} attempts`);
    };
    const destroyEngines = async () => {
        for (const entry of Object.values(enginePool)) {
            if (!entry) continue;
            try { entry.engine?.disposeResources?.(); } catch { /* ignore */ }
            try { entry.handle?.dispose?.(); } catch { /* ignore */ }
            // VRAIE destruction du contexte GPU (device.destroy / loseContext)
            await destroyGpuContext(entry.context);
        }
        enginePool.webgl2 = undefined;
        enginePool.webgpu = undefined;
    };

    // The cone length is fixed per dataset: derived from the preparation distances (static town).
    // Un profil par page : le 2e profil dans la MÊME page se dégrade sur iGPU (webgpu 750 ms seul
    // → ~20 s après webgl2, et réciproquement), même après loseContext. Le runner lance donc une
    // page par profil via ?profile= ; sans paramètre, les deux profils tournent en page unique.
    const requestedProfiles: string[] = Array.isArray(args.benchmarkProfiles) && args.benchmarkProfiles.length > 0
        ? args.benchmarkProfiles
        : ['webgpu', 'webgl2'];
    const profilesToRun: ('webgl2' | 'webgpu')[] = requestedProfiles.filter((p) => p === 'webgl2' || p === 'webgpu');
    console.warn(`[PROF] benchmarkProfiles=${JSON.stringify(args.benchmarkProfiles)} → running=${JSON.stringify(profilesToRun)}`);
    for (const p of profilesToRun) {
        try { await getEngine(p); break; } catch (e) {
            skippedErrors.push(`${p}/init: ${e instanceof Error ? e.message : String(e)}`);
            console.warn(`[PROF] init ${p} failed, trying next:`, e);
        }
    }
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
                    for (const profile of profilesToRun) {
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
        // Chronos par étape émis par shrivelingCore (computeConeYear) — joints au rapport.
        const coreSteps: { step: string; ms: number }[] = [];
        const stepCallback = (stepName: string, durationMs: number) => {
            coreSteps.push({ step: stepName, ms: Math.round(durationMs * 1000) / 1000 });
        };
        const encodedRestrictionMode = encodeFinalConeRestrictionMode(restrictionMode as any);
        const { engine, gl, contextState } = await getEngine(profile);
        // Après une perte de contexte GL, chaque appel WebGL échoue en INVALID_OPERATION et
        // produit des timings bidon : on abort immédiatement pour envoyer le run en skippedErrors.
        const assertContextAlive = () => {
            if (profile === 'webgl2' && (contextState.lost || gl?.isContextLost())) {
                throw new Error(`WebGL2 context lost pendant le run ${profile}@${year} — résultats invalides, run abandonné`);
            }
        };
        assertContextAlive();
        try {
            const staticTown = cachedStaticTown;
            if (!staticTown) throw new Error(`No static town available for ${profile}`);
            const memory = measureMemory();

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

            // ── Pipeline annuel délégué à shrivelingCore ────────────────────
            // Le core possède la séquence prepare → curves → fused (+readback) → final
            // et émet les chronos par étape via onStep ; le benchmark reste une couche fine.
            const { atlas, phase } = getEdgeAlphaPhase(profile);
            const gpuResident = profile === 'webgpu' ? gpuAlphaChainResults.webgpu?.gpuResidentChain : undefined;
            const yearIndexForAlpha = preparedDataset.yearValues.indexOf(year);
            const annualConesHint = gpuResident || !phase ? undefined : buildAnnualConeSamplesFromPhase(atlas, phase, yearIndexForAlpha, cityCount);
            void annualConesHint; // le core reconstruit depuis edgeAlpha ; hint conservé pour parité future

            const pipelineResult = await computeConeYear(
                { onStep: stepCallback, measureGpuTime, assertAlive: assertContextAlive },
                {
                    engine,
                    staticTown,
                    preparedDataset: preparedDatasetWithTimeline,
                    cityCount,
                    azimuthSampleCount: args.azimuthSampleCount,
                    neighborLimit: args.neighborLimit,
                    attenuationRadians: args.attenuationRadians,
                    year,
                    coneLengthMeters,
                    restrictionMode,
                    edgeAlpha: phase ? { atlas, phase } : null,
                    gpuResidentChain: gpuResident ?? null,
                    readbackFusedCones: args.benchmarkMode === 'parity',
                    readbackRawRim: args.benchmarkMode === 'parity',
                },
            );
            const timings = {
                pipelinePrepareMs: pipelineResult.timings.pipelinePrepareMs,
                curvesMs: pipelineResult.timings.curvesMs,
                fusedConesMs: pipelineResult.timings.fusedConesMs,
                finalConesMs: pipelineResult.timings.finalConesMs,
                gpuAlphaChainBuildMs: gpuAlphaChainBuildMs[profile] ?? 0,
                totalMs: 0,
            };
            timings.totalMs = timings.pipelinePrepareMs + timings.curvesMs + timings.fusedConesMs + timings.finalConesMs + timings.gpuAlphaChainBuildMs;
            const { fusedConesData, finalOutput } = pipelineResult;

            // Validation post-readback : détecte le garbage d'un context lost silencieux
            // (gl.isContextLost() non fiable sur ce driver iGPU — le GPU produit des valeurs
            // invalides sans lever d'erreur). ECEF valide ≈ [-7e6, 7e6] m (rayon Terre).
            if (profile === 'webgl2' && fusedConesData && fusedConesData.length > 0) {
                let invalidCount = 0;
                const samples = Math.min(fusedConesData.length, 1000);
                for (let i = 0; i < samples; i++) {
                    const v = fusedConesData[i];
                    if (v !== v || !isFinite(v) || Math.abs(v) > 1e8) invalidCount++; // NaN, Inf, ou >100000km
                }
                if (invalidCount > samples * 0.1) {
                    throw new Error(`WebGL2 fused-cones garbage detecté (${invalidCount}/${samples} valeurs invalides) — context perdu silencieusement, run abandonné`);
                }
            }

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
                    gpuTimings: pipelineResult.gpuTimings,
                    memory,
                    coreSteps: coreSteps.slice(),
                },
                fusedCones: fusedConesData,
                rawRimData: pipelineResult.rawRimData,
                finalOutput,
                cpuFusedCones,
                cpuTraceInputs: args.benchmarkMode === 'parity' ? { cityMatrices: staticTown.cityNed2EcefMatrices, neighborsByCity } : undefined,
            };
        } finally {
            // Moteur persistant : resources libérées par destroyEngines() à la fin du benchmark.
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

    // Profil externe : un profil à la fois, contexte GPU intégralement régénéré puis libéré.
    // Évite de maintenir WebGL2 + WebGPU simultanément (pression mémoire/contextuelle fatale sur iGPU).
    for (const profile of profilesToRun) {
        if (stopEarly) break;
        // Délai entre profils pour laisser le GPU récupérer après destroy du profil précédent (même page)
        if (profile !== profilesToRun[0]) await new Promise(r => setTimeout(r, 3000));
        await buildAlphaChain(profile);
        for (const restrictionMode of args.restrictionModes as string[]) {
            if (stopEarly) break;
            for (const year of selectedYears) {
                if (stopEarly) break;
                for (const coneLengthMeters of args.coneLengths as number[]) {
                    if (stopEarly) break;
                    console.log(`Running ${args.benchmarkMode} benchmark: profile=${profile} restriction=${restrictionMode}, year=${year}, coneLength=${coneLengthMeters}`);
                    try {
                        const { run, fusedCones, rawRimData, finalOutput, cpuFusedCones, cpuTraceInputs } = await runProfile(profile, year, coneLengthMeters, restrictionMode);
                        runs.push(run);
                        emitProgress(); // <--- Heartbeat
                        recordsByProfile[profile].set(`${restrictionMode}|${year}|${coneLengthMeters}`, { algorithm: 'exhaustive', stabilityLimit: 360, restrictionMode, fusedCones, rawRimData, finalOutput, cpuFusedCones, cpuTraceInputs });
                        if (args.debugMaxRuns > 0 && runs.length >= args.debugMaxRuns) stopEarly = true;
                    } catch (error) {
                        const errorMessage = error instanceof Error ? error.message : String(error);
                        const stackHead = error instanceof Error ? (error.stack?.split('\n').slice(1, 3).join(' | ') ?? '') : '';
                        const message = `${errorMessage} [${stackHead}]`;
                        const skipKey = `${profile}/exhaustive/SL360`;
                        // Déduplique les skips webgl2 (capacité matérielle) pour ne pas noyer le rapport.
                        if (profile === 'webgl2' && skippedErrors.some((e) => e.startsWith(skipKey))) {
                            if (args.debugWebgpuFailures && (profile as string) === 'webgpu') throw error;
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
        await destroyEngines();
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
        // CPU reference matrices for dynamic town comparison
        const cpuRefMatricesForLinks = computeNed2EcefMatricesFromLatLon(preparedDataset.cities, EARTH_RADIUS_METERS);
        for (const comboKey of comboKeys) {
            const [restrictionMode, yearStr, coneLengthStr] = comboKey.split('|');
            const year = Number(yearStr);
            const coneLengthMeters = Number(coneLengthStr);
            for (const profile of ['webgl2', 'webgpu'] as const) {
                const profileRec = recordsByProfile[profile].get(comboKey);
                const cpuRec = recordsByProfile.cpu.get(comboKey);
                if (!profileRec || !cpuRec) continue;
                if (!cpuRec.cpuFusedCones) continue;

                // ── Dynamic town links: compare GPU-path links vs CPU-ref links ──
                // GPU static town matrices → CPU reference dynamic town
                // vs CPU reference matrices → CPU reference dynamic town
                if (cachedStaticTown) {
                    const gpuDynTown = computeDynamicTownPrecompute(preparedDataset, cachedStaticTown, timeline, year).get(year);
                    const cpuRefStaticTown = { ...cachedStaticTown, cityNed2EcefMatrices: cpuRefMatricesForLinks } as any;
                    const cpuRefDynTown = computeDynamicTownPrecompute(preparedDataset, cpuRefStaticTown, timeline, year).get(year);
                    if (gpuDynTown && cpuRefDynTown) {
                        const gpuLinks = gpuDynTown.terrestrialLinks;
                        const cpuLinks = cpuRefDynTown.terrestrialLinks;
                        const linksLen = Math.min(gpuLinks.length, cpuLinks.length);
                        const dynamicTownLinksStats = linksLen > 0
                            ? helpers.compareNumericArrays(
                                cpuLinks instanceof Float32Array ? cpuLinks.subarray(0, linksLen) : new Float32Array(cpuLinks).subarray(0, linksLen),
                                gpuLinks instanceof Float32Array ? gpuLinks.subarray(0, linksLen) : new Float32Array(gpuLinks).subarray(0, linksLen),
                                1e-5,
                                { relativeTolerance: 1e-6 },
                            )
                            : { sampleCount: 0, mismatchCount: 0, maxAbs: 0, meanAbs: 0, stdDevAbs: 0, firstMismatchIndex: null };
                        const gpuRanges = gpuDynTown.cityLinkRanges;
                        const cpuRanges = cpuRefDynTown.cityLinkRanges;
                        const rangesLen = Math.min(gpuRanges.length, cpuRanges.length);
                        let rangeMismatches = 0;
                        for (let i = 0; i < rangesLen; i++) {
                            if ((gpuRanges[i] ?? 0) !== (cpuRanges[i] ?? 0)) rangeMismatches++;
                        }
                        comparisons.push({
                            kind: 'cpu', stage: 'dynamic-town-links', year, coneLengthMeters, restrictionMode,
                            profile: 'cpu', otherProfile: profile,
                            algorithm: 'dynamic-town', otherAlgorithm: 'dynamic-town',
                            stabilityLimit: 0, otherStabilityLimit: 0,
                            stats: { ...dynamicTownLinksStats, mismatchCount: dynamicTownLinksStats.mismatchCount + rangeMismatches, sampleCount: linksLen + rangesLen },
                        });
                    }
                }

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

                // ── Raw rim parity (pass A intermediate, §36 step 4) ──
                if (profileRec.rawRimData && cpuRec.cpuFusedCones) {
                    const gpuRim = profileRec.rawRimData;
                    const cpuFused = cpuRec.cpuFusedCones;
                    const rayCount = Math.min(gpuRim.length / 4, cpuFused.length / 4);
                    const cpuRimXyz = new Float32Array(rayCount * 3);
                    for (let i = 0; i < rayCount; i += 1) {
                        cpuRimXyz[i * 3] = cpuFused[i * 4] ?? 0;
                        cpuRimXyz[i * 3 + 1] = cpuFused[i * 4 + 1] ?? 0;
                        cpuRimXyz[i * 3 + 2] = cpuFused[i * 4 + 2] ?? 0;
                    }
                    const gpuRimXyz = new Float32Array(rayCount * 3);
                    for (let i = 0; i < rayCount; i += 1) {
                        gpuRimXyz[i * 3] = gpuRim[i * 4] ?? 0;
                        gpuRimXyz[i * 3 + 1] = gpuRim[i * 4 + 1] ?? 0;
                        gpuRimXyz[i * 3 + 2] = gpuRim[i * 4 + 2] ?? 0;
                    }
                    const rawRimStats = helpers.compareNumericArrays(cpuRimXyz, gpuRimXyz, CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS, { relativeTolerance: 1e-6 });
                    comparisons.push({ kind: 'cpu', stage: 'raw-rim', year, coneLengthMeters, restrictionMode, profile: 'cpu', otherProfile: profile, algorithm: 'exhaustive', otherAlgorithm: 'exhaustive', stabilityLimit: 360, otherStabilityLimit: 360, stats: rawRimStats });

                    // ── Raw rim KERNEL parity: GPU raw rim vs CPU kernel with SAME GPU links ──
                    // Isolates kernel computation from link source divergence (atlas-quantized vs float64 atan2).
                    const { atlas: profAtlas, phase: profPhase } = getEdgeAlphaPhase(profile);
                    const dynTown = computeDynamicTownPrecompute(preparedDataset, cachedStaticTown, timeline, year).get(year);
                    if (profPhase && cachedStaticTown && dynTown) {
                        const yearIdx = preparedDataset.yearValues.indexOf(year);
                        const gpuAnnualCones = buildAnnualConeSamplesFromPhase(profAtlas, profPhase, yearIdx, cityCount);
                        const gpuLinks = buildAnnualConeLinks(gpuAnnualCones, dynTown.roadAlpha);
                        const neighborsByCityForKernel = buildNeighborsByCity(cachedStaticTown.overlapCandidates, cachedStaticTown.overlapCandidateCounts, args.neighborLimit);
                        let neighborLimit = 0;
                        for (const neighbors of neighborsByCityForKernel.values()) neighborLimit = Math.max(neighborLimit, neighbors.length);
                        const overlapCandidates = new Uint32Array(cityCount * Math.max(neighborLimit, 1)).fill(0xFFFFFFFF);
                        const overlapCandidateCounts = new Uint32Array(cityCount);
                        for (const [ci, neighbors] of neighborsByCityForKernel) {
                            overlapCandidateCounts[ci] = neighbors.length;
                            for (let idx = 0; idx < neighbors.length; idx++) overlapCandidates[ci * neighborLimit + idx] = neighbors[idx] ?? 0xFFFFFFFF;
                        }
                        const cpuSameLinks = computeFusedConesFromGpuBuffers({
                            cityMatrices: cachedStaticTown.cityNed2EcefMatrices,
                            cityLinks: gpuLinks.terrestrialLinks,
                            cityLinkRanges: gpuLinks.cityLinkRanges,
                            overlapCandidates,
                            overlapCandidateCounts,
                            roadAlpha: dynTown.roadAlpha,
                            coneLengthMeters,
                            attenuationRadians: args.attenuationRadians,
                            azimuthSampleCount: args.azimuthSampleCount,
                            neighborLimit,
                            algorithmMode: 1,
                        });
                        const cpuSameLinksRimXyz = new Float32Array(rayCount * 3);
                        for (let i = 0; i < rayCount; i += 1) {
                            cpuSameLinksRimXyz[i * 3] = cpuSameLinks[i * 4] ?? 0;
                            cpuSameLinksRimXyz[i * 3 + 1] = cpuSameLinks[i * 4 + 1] ?? 0;
                            cpuSameLinksRimXyz[i * 3 + 2] = cpuSameLinks[i * 4 + 2] ?? 0;
                        }
                        const kernelParityStats = helpers.compareNumericArrays(cpuSameLinksRimXyz, gpuRimXyz, CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS, { relativeTolerance: 1e-6 });
                        comparisons.push({ kind: 'cpu', stage: 'raw-rim-kernel', year, coneLengthMeters, restrictionMode, profile: 'cpu', otherProfile: profile, algorithm: 'same-links', otherAlgorithm: 'same-links', stabilityLimit: 360, otherStabilityLimit: 360, stats: kernelParityStats });
                    }
                }
            }
            const w = recordsByProfile.webgl2.get(comboKey);
            const g = recordsByProfile.webgpu.get(comboKey);
            if (w && g) {
                comparisons.push({ kind: 'profile', stage: 'fused-cones', year, coneLengthMeters, restrictionMode, profile: 'webgl2', otherProfile: 'webgpu', algorithm: 'exhaustive', otherAlgorithm: 'exhaustive', stabilityLimit: 360, otherStabilityLimit: 360, stats: compareSharedPrefix(w.fusedCones, g.fusedCones) });
                comparisons.push({ kind: 'profile', stage: 'final-cones', year, coneLengthMeters, restrictionMode, profile: 'webgl2', otherProfile: 'webgpu', algorithm: 'exhaustive', otherAlgorithm: 'exhaustive', stabilityLimit: 360, otherStabilityLimit: 360, stats: compareSharedPrefix(w.finalOutput?.finalConeGeometry, g.finalOutput?.finalConeGeometry) });
                if (w.rawRimData && g.rawRimData) {
                    comparisons.push({ kind: 'profile', stage: 'raw-rim', year, coneLengthMeters, restrictionMode, profile: 'webgl2', otherProfile: 'webgpu', algorithm: 'exhaustive', otherAlgorithm: 'exhaustive', stabilityLimit: 360, otherStabilityLimit: 360, stats: compareSharedPrefix(w.rawRimData, g.rawRimData) });
                }
            }
        }
    }

    // ── GPU alpha chain parity (②+④+⑤ vs CPU oracle, direct comparison) ──
    let gpuAlphaChainParity: { webgpu?: { azimuthMismatches: number; alphaMismatches: number; destMismatches: number; maxAzimuthDiff: number; maxAlphaDiff: number; meanAbs: number; stdDevAbs: number; phaseLengthCpu: number; phaseLengthGpu: number }; webgl2?: { azimuthMismatches: number; alphaMismatches: number; destMismatches: number; maxAzimuthDiff: number; maxAlphaDiff: number; meanAbs: number; stdDevAbs: number; phaseLengthCpu: number; phaseLengthGpu: number } } | null = null;
    if (isParityBenchmark) {
        const cpuOracle = getEdgeAlphaPhase();
        if (!cpuOracle.phase) throw new Error('CPU oracle phase missing');
        const parityRecord: Record<string, { azimuthMismatches: number; alphaMismatches: number; destMismatches: number; maxAzimuthDiff: number; maxAlphaDiff: number; meanAbs: number; stdDevAbs: number; phaseLengthCpu: number; phaseLengthGpu: number }> = {};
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
            let sumAbs = 0;
            let sumSqAbs = 0;
            let absCount = 0;
            for (let i = 0; i < len; i++) {
                const aDiff = Math.abs((gpuResult.phase.edgeAzimuthRadians[i] ?? 0) - (cpuOracle.phase.edgeAzimuthRadians[i] ?? 0));
                if (aDiff > 1e-4) azimuthMismatches++;
                maxAzimuthDiff = Math.max(maxAzimuthDiff, aDiff);
                const alphaDiff = Math.abs((gpuResult.phase.edgeAlphaRadians[i] ?? 0) - (cpuOracle.phase.edgeAlphaRadians[i] ?? 0));
                if (alphaDiff > 1e-4) alphaMismatches++;
                maxAlphaDiff = Math.max(maxAlphaDiff, alphaDiff);
                const elementDiff = Math.max(aDiff, alphaDiff);
                sumAbs += elementDiff;
                sumSqAbs += elementDiff * elementDiff;
                absCount += 1;
                if ((gpuResult.phase.edgeDestinationCityIndexes[i] ?? 0) !== (cpuOracle.phase.edgeDestinationCityIndexes[i] ?? 0)) destMismatches++;
            }
            const meanAbs = absCount > 0 ? sumAbs / absCount : 0;
            const variance = absCount > 0 ? sumSqAbs / absCount - meanAbs * meanAbs : 0;
            const stdDevAbs = Math.sqrt(Math.max(0, variance));
            parityRecord[profile] = { azimuthMismatches, alphaMismatches, destMismatches, maxAzimuthDiff, maxAlphaDiff, meanAbs, stdDevAbs, phaseLengthCpu: cpuLen, phaseLengthGpu: gpuLen };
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
                stats: { sampleCount: cpuLen, mismatchCount: azimuthMismatches + alphaMismatches + destMismatches, maxAbs: Math.max(maxAzimuthDiff, maxAlphaDiff), meanAbs: parityRecord[profile]?.meanAbs ?? 0, stdDevAbs: parityRecord[profile]?.stdDevAbs ?? 0, firstMismatchIndex: null },
            });
        }
        gpuAlphaChainParity = Object.keys(parityRecord).length > 0 ? parityRecord as any : null;
    }

    await destroyEngines();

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
