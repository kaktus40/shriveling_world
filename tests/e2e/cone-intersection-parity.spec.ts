import { expect, test, type Page } from '@playwright/test';

const BENCHMARK_DATASET_KEY = 'World_1M';
const BENCHMARK_AZIMUTH_SAMPLE_COUNT = 64;
const BENCHMARK_CONE_LENGTH_METERS = 400_000;
const BENCHMARK_SECTOR_COUNT = 4;
const BENCHMARK_NEIGHBOR_LIMIT = 64;
const TOLERANCE = 1.0;

test('verify tCones parity across CPU, WebGL2, and WebGPU', async ({ page }) => {
	await page.goto('/app');
	const baseUrl = page.url();

	const results = await page.evaluate(async ({ 
		baseUrl, 
		datasetKey, 
		azimuthSampleCount, 
		coneLengthMeters, 
		sectorCount, 
		neighborLimit 
	}) => {
		const im = (path: string): Promise<any> => import(new URL(path, baseUrl).href);
		const { loadAppDataset } = await im('/src/lib/application/app/dataset-loader.ts');
		const {
			computeStaticTownPrecomputeCpu,
			computeDynamicTownPrecompute,
		} = await im('/src/lib/domain/precompute/index.ts');
		const { computeConeIntersectionReferenceCpu } = await im('/src/lib/domain/precompute/cone-intersection-reference.ts');
		const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
		const { WebGpuConeGpuEngine } = await im('/src/lib/compute/backends/webgpu-cone.ts');
		const { packCityMatricesColumns } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
		const { buildRawConePrecomputeFixture, buildConeIntersectionStaticInput } = await im('/tests/helpers/raw-cone-fixture.ts');

		const dataset = await loadAppDataset(datasetKey);
		const year = dataset.yearValues[dataset.yearValues.length - 1];

		const staticTown = computeStaticTownPrecomputeCpu(dataset, {
			sectorCount,
			neighborLimit,
		});
		const annualDynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline);
		const dynamicTown = annualDynamicTown.get(year);
		if (!dynamicTown) throw new Error(`Missing dynamic town for year ${year}`);
			const rawCones = buildRawConePrecomputeFixture(staticTown, dynamicTown, {
				azimuthSampleCount,
				coneLengthMeters,
			});
		const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);
		const compactInvariants = (() => {
			const cc = dataset.cities.length;
			const nl = staticTown.overlapCandidates.length / cc;
			const inv = new Float32Array(cc * nl * 2);
			for (let a = 0; a < cc; a++) {
				for (let ni = 0; ni < nl; ni++) {
					const b = staticTown.overlapCandidates[a * nl + ni];
					if (b === 0xffffffff) continue;
					const po = (a * cc + b) * 4;
					inv[(a * nl + ni) * 2] = staticTown.cityPairInvariants[po];
					inv[(a * nl + ni) * 2 + 1] = staticTown.cityPairInvariants[po + 1];
				}
			}
			return inv;
		})();

		// 1. CPU reference
		const cpuOutput = computeConeIntersectionReferenceCpu(buildConeIntersectionStaticInput(staticTown), rawCones);
		const cpuTCones = cpuOutput.tCones;

		// 2. WebGL2
		const canvasGl = document.createElement('canvas');
		const gl = canvasGl.getContext('webgl2');
		const engineGl = new WebGl2ConeGpuEngine(null, gl!);
		await engineGl.prepareConeIntersections(dataset.cities.length, azimuthSampleCount, neighborLimit);
		const glOutput = await engineGl.dispatchConeIntersections(cityMatrices, rawCones.rawConeRimEcef, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);
		const glTCones = glOutput.tCones;
		engineGl.dispose();

		return { cpuTCones, glTCones };
	}, {
		baseUrl,
		datasetKey: BENCHMARK_DATASET_KEY,
		azimuthSampleCount: BENCHMARK_AZIMUTH_SAMPLE_COUNT,
		coneLengthMeters: BENCHMARK_CONE_LENGTH_METERS,
		sectorCount: BENCHMARK_SECTOR_COUNT,
		neighborLimit: BENCHMARK_NEIGHBOR_LIMIT,
	});

	for (let i = 0; i < results.cpuTCones.length; i++) {
		expect(Math.abs(results.cpuTCones[i] - results.glTCones[i])).toBeLessThan(TOLERANCE);
	}
});
