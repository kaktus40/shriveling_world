import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

test('cone intersections WebGPU probe', async ({ page }) => {
	test.setTimeout(180_000);
	const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
	const jsonPath = resolve(reportRoot, 'cone-intersections-probe.latest.json');
	const mdPath = resolve(reportRoot, 'cone-intersections-probe.latest.md');
	page.on('console', (msg) => {
		if (msg.type() === 'log') console.log(`[browser] ${msg.text()}`);
	});

	await page.goto('/app', { waitUntil: 'load', timeout: 60_000 });

	const result = await page.evaluate(async () => {
		const status: Record<string, unknown> = { phases: [] as string[] };
		const phases = status.phases as string[];
		const addPhase = (phase: string) => phases.push(phase);
		(globalThis as { __coneDebugIntersectionPhases?: boolean }).__coneDebugIntersectionPhases = true;

		try {
			const {
				loadAppDataset,
			} = await import('/src/lib/application/app/dataset-loader.ts');
			const { createBabylonEngine } = await import('/src/lib/compute/backends/engine-factory.ts');
			const { WebGpuConeGpuEngine } = await import('/src/lib/compute/backends/webgpu-cone.ts');
			const {
				computeStaticTownPrecomputeCpu,
				computeDynamicTownPrecompute,
			} = await import('/src/lib/domain/precompute/index.ts');
			const { buildRawConePrecomputeFixture, buildConeIntersectionStaticInput } = await import('/tests/helpers/raw-cone-fixture.ts');
			const { computeConeIntersectionReferenceCpu } = await import('/src/lib/domain/precompute/cone-intersection-reference.ts');
			const { packCityMatricesColumns } = await import('/src/lib/compute/shared/final-cone-geometry.ts');

			addPhase('dataset-load:start');
			const dataset = await loadAppDataset('World_1M');
			addPhase('dataset-load:done');

			const year = dataset.yearValues[0] ?? 0;
			const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount: 4, neighborLimit: 12 });
			const annualDynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline);
			const dynamicTown = annualDynamicTown.get(year);
			if (!dynamicTown) throw new Error(`Missing dynamic town for year ${year}`);
			const azimuthSampleCount = 18;
			const rawCones = buildRawConePrecomputeFixture(staticTown, dynamicTown, {
				azimuthSampleCount,
				coneLengthMeters: 400_000,
				attenuationRadians: 0.2617993878,
			});
			const intersectionsCpu = computeConeIntersectionReferenceCpu(buildConeIntersectionStaticInput(staticTown), rawCones);
			const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);
			const compactInvariants = (() => {
				const cc = dataset.cities.length;
				const nl = staticTown.overlapCandidates.length / cc;
				const inv = new Float32Array(cc * nl * 2);
				for (let a = 0; a < cc; a += 1) {
					for (let ni = 0; ni < nl; ni += 1) {
						const b = staticTown.overlapCandidates[a * nl + ni];
						if (b === 0xffffffff) continue;
						const po = (a * cc + b) * 4;
						inv[(a * nl + ni) * 2] = staticTown.cityPairInvariants[po];
						inv[(a * nl + ni) * 2 + 1] = staticTown.cityPairInvariants[po + 1];
					}
				}
				return inv;
			})();

			addPhase('engine:start');
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			document.body.appendChild(canvas);
			try {
				const handle = await Promise.race([
					createBabylonEngine('webgpu', canvas),
 					new Promise((_, reject) => setTimeout(() => reject(new Error('webgpu engine init timeout')), 30_000)),
 				]);
				const coneEngine = new WebGpuConeGpuEngine(handle.engine);
				addPhase('raw-prepare:start');
				const rawCpu = buildRawConePrecomputeFixture(staticTown, dynamicTown, { azimuthSampleCount, coneLengthMeters: 400_000, attenuationRadians: 0.2617993878 });
				await coneEngine.prepareCombinedRawFinal(dataset.cities.length, azimuthSampleCount);
				addPhase('raw-prepare:done');
				addPhase('intersections-prepare:start');
				await coneEngine.prepareConeIntersections(dataset.cities.length, azimuthSampleCount, staticTown.overlapCandidates.length / dataset.cities.length, { includeDebugMetadata: false, stabilityLimit: 32, algorithmMode: 1 });
				addPhase('intersections-prepare:done');
				addPhase('intersections-dispatch:start');
				const intersectionsGpu = await Promise.race([
					coneEngine.dispatchConeIntersections(
						cityMatrices,
						rawCpu.rawConeRimEcef,
						staticTown.overlapCandidates,
						staticTown.overlapCandidateCounts,
						compactInvariants,
					),
					new Promise((_, reject) => setTimeout(() => reject(new Error('cone intersections dispatch timeout')), 30_000)),
				]);
				addPhase('intersections-dispatch:done');
				coneEngine.dispose();
				handle.dispose();
				canvas.remove();

				const delta = Math.max(
					0,
					Math.abs((intersectionsCpu.tCones[0] ?? 0) - ((intersectionsGpu as { tCones: Float32Array }).tCones[0] ?? 0)),
				);
				return { success: true, phases, delta };
			} catch (error) {
				canvas.remove();
				return { success: false, phases, error: error instanceof Error ? error.message : String(error) };
			}
		} catch (error) {
			return { success: false, phases, error: error instanceof Error ? error.message : String(error) };
		}
	});

	mkdirSync(reportRoot, { recursive: true });
	writeFileSync(jsonPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
	writeFileSync(mdPath, `# Cone Intersections Probe\n\n- success: ${result.success}\n- delta: ${result.delta ?? 'n/a'}\n- phases: ${(result.phases ?? []).join(', ')}\n- error: ${result.error ?? 'none'}\n`, 'utf8');

	expect(result.success, JSON.stringify(result)).toBe(true);
});
