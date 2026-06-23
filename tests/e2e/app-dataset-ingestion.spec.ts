// @ts-nocheck
import { expect, test } from '@playwright/test';

test('loads Japan and World_1M through the browser loader without stalling', async ({ page }) => {
	await page.goto('/app');

	const result = await page.evaluate(async () => {
		const { loadAppDataset } = await import('/src/lib/application/app/load-reduced-dataset.ts');

		async function run(datasetKey: string) {
			const events: Array<
				| { kind: 'phase'; phaseIndex: number; phaseCount: number }
				| { kind: 'issue'; level: 'warning' | 'error'; source: string | null }
				| { kind: 'timing'; stage: string; durationMs: number }
			> = [];
			const started = performance.now();
			const data = await loadAppDataset(
				datasetKey,
				(event) => {
					if (typeof event === 'number') {
						return;
					}
					if (event.kind === 'phase') {
						events.push({ kind: 'phase', phaseIndex: event.phaseIndex, phaseCount: event.phaseCount });
					} else {
						events.push({ kind: 'issue', level: event.level, source: event.source ?? null });
					}
				},
				fetch,
				(event) => {
					events.push({ kind: 'timing', stage: event.stage, durationMs: event.durationMs });
				},
			);

			const timings = events
				.filter((event): event is { kind: 'timing'; stage: string; durationMs: number } => event.kind === 'timing')
				.map((event) => ({ stage: event.stage, durationMs: Math.round(event.durationMs) }))
				.sort((left, right) => right.durationMs - left.durationMs);
			const subStageTimings = timings.filter((event) => event.stage !== 'total');

			return {
				datasetKey,
				ms: Math.round(performance.now() - started),
				cityCount: data.cities.length,
				edgeCount: data.edges.length,
				countryCount: data.countryCount,
				yearValues: data.yearValues.length,
				phaseCount: events.filter((event) => event.kind === 'phase').length,
				issueCount: events.filter((event) => event.kind === 'issue').length,
				timings,
				slowestStage: subStageTimings[0] ?? null,
			};
		}

		return {
			japan: await run('Japan'),
			world: await run('World_1M'),
		};
	});

	console.log('Loader timings:', JSON.stringify(result, null, 2));

	expect(result.japan.cityCount).toBeGreaterThan(0);
	expect(result.japan.edgeCount).toBeGreaterThan(0);
	expect(result.japan.countryCount).toBeGreaterThan(0);
	expect(result.japan.phaseCount).toBe(6);
	expect(result.japan.ms).toBeLessThan(5_000);
	expect(result.japan.slowestStage).not.toBeNull();
	expect(result.japan.slowestStage?.stage).not.toBe('total');

	expect(result.world.cityCount).toBeGreaterThan(result.japan.cityCount);
	expect(result.world.edgeCount).toBeGreaterThan(result.japan.edgeCount);
	expect(result.world.countryCount).toBeGreaterThan(0);
	expect(result.world.phaseCount).toBe(6);
	expect(result.world.ms).toBeLessThan(5_000);
	expect(result.world.slowestStage).not.toBeNull();
	expect(result.world.slowestStage?.stage).not.toBe('total');

	expect(result.japan.issueCount).toBeGreaterThan(0);
	expect(result.world.issueCount).toBeGreaterThan(0);
});
