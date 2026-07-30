import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { ensureSynthetic5000Dataset, readSyntheticDatasetFiles } from './helpers/phase2-synthetic-cone.node';

test.describe.configure({ mode: 'serial' });

test.skip(process.env.RUN_CURVE_YEAR_BENCHMARK !== '1', 'Set RUN_CURVE_YEAR_BENCHMARK=1 to run the curve year benchmark.');

test('curve year replay benchmark', async ({ page }) => {
	test.setTimeout(3_600_000);
	const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
	const jsonPath = resolve(reportRoot, 'curve-year-replay.latest.json');
	const mdPath = resolve(reportRoot, 'curve-year-replay.latest.md');
	const syntheticDir = resolve(process.cwd(), 'benchmark', 'synthetic-dataset');

	await ensureSynthetic5000Dataset(syntheticDir, 1250, 20, 50, 0.4, 42);
	const syntheticFiles = readSyntheticDatasetFiles(syntheticDir);
	await page.goto('/', { waitUntil: 'domcontentloaded' });

	const report = await page.evaluate(async (args) => {
		const im = (path: string) => import(new URL(path, args.baseUrl).href);
		const {
			mergeScientificDatasetFiles,
			computeScientificTimeline,
			ingestDataset,
			prepareDataset,
		} = await im('/src/lib/domain/data/index.ts');
		const { buildAnnualEdgeSamples, computeDynamicTownPrecompute } = await im('/src/lib/domain/precompute/index.ts');
		const { assembleStaticTownPrecompute } = await im('/src/lib/domain/precompute/static-town-assembly.ts');
		const { WebGl2CurveComputeBackend } = await im('/src/lib/compute/backends/curve-compute-backend.ts');
		const { APP_DEFAULT_PROJECTION_SETTINGS } = await im('/src/lib/application/app/projection.ts');

		const createNedBasis = (longitudeRadians: number, latitudeRadians: number, radius: number) => {
			const cosLatitude = Math.cos(latitudeRadians);
			const sinLatitude = Math.sin(latitudeRadians);
			const cosLongitude = Math.cos(longitudeRadians);
			const sinLongitude = Math.sin(longitudeRadians);
			return {
				north: [-sinLatitude * cosLongitude, -sinLatitude * sinLongitude, cosLatitude] as const,
				east: [-sinLongitude, cosLongitude, 0] as const,
				down: [-cosLatitude * cosLongitude, -cosLatitude * sinLongitude, -sinLatitude] as const,
				position: [radius * cosLatitude * cosLongitude, radius * sinLatitude, radius * cosLatitude * sinLongitude] as const,
			};
		};

		const buildCityMatrices = (cities: ReadonlyArray<{ longitudeRadians: number; latitudeRadians: number }>) => {
			const radius = 6_371_000;
			const matrices = new Float32Array(cities.length * 16);
			for (let index = 0; index < cities.length; index += 1) {
				const city = cities[index];
				const basis = createNedBasis(city.longitudeRadians, city.latitudeRadians, radius);
				const offset = index * 16;
				matrices[offset + 0] = basis.north[0];
				matrices[offset + 1] = basis.north[1];
				matrices[offset + 2] = basis.north[2];
				matrices[offset + 3] = 0;
				matrices[offset + 4] = basis.east[0];
				matrices[offset + 5] = basis.east[1];
				matrices[offset + 6] = basis.east[2];
				matrices[offset + 7] = 0;
				matrices[offset + 8] = basis.down[0];
				matrices[offset + 9] = basis.down[1];
				matrices[offset + 10] = basis.down[2];
				matrices[offset + 11] = 0;
				matrices[offset + 12] = basis.position[0];
				matrices[offset + 13] = basis.position[1];
				matrices[offset + 14] = basis.position[2];
				matrices[offset + 15] = 1;
			}
			return matrices;
		};

		const merged = mergeScientificDatasetFiles('synthetic-5000', args.syntheticFiles as { name: string; text: string }[]);
		const timeline = computeScientificTimeline(merged);
		const prepared = prepareDataset(ingestDataset({
			datasetKey: merged.datasetKey,
			cities: merged.cities.map((city) => ({
				code: String(city.cityCode),
				name: city.cityName,
				latitudeDegrees: city.latitude,
				longitudeDegrees: city.longitude,
				yearlyRoadAlphaDegrees: Object.fromEntries(timeline.years.map((year) => [year, ((timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180) / Math.PI])),
			})),
			edges: merged.transportNetwork.map((edge) => ({
				originCode: String(edge.cityCodeOri),
				destinationCode: String(edge.cityCodeDes),
			})),
		}));
		const staticTown = assembleStaticTownPrecompute(merged.datasetKey, prepared.cities.length, 36, 100, {
			cityNed2EcefMatrices: buildCityMatrices(prepared.cities),
		});
		const preparedWithTimeline = { ...prepared, scientificTimeline: timeline, scientificDataset: merged } as const;
		const backend = new WebGl2CurveComputeBackend({}, document.createElement('canvas').getContext('webgl2', { antialias: false, alpha: false, desynchronized: true }) as WebGL2RenderingContext);
		const years = timeline.years.slice(0, Math.min(6, timeline.years.length));
		const iterations: Array<{ year: number; durationMs: number; curveCount: number; replayCount: number; controlPoints: number }> = [];
		let replayCount = 0;

		for (const year of years) {
			const startedAt = performance.now();
			const context = backend.prepare(preparedWithTimeline, year);
			if (!context) continue;
			const yearlyData = timeline.yearlyData.get(year);
			if (!yearlyData) continue;
			const annualSamples = buildAnnualEdgeSamples({ preparedDataset: prepared, mergedDataset: merged, staticTown, timeline, year });
			const output = await backend.dispatch(context, {
				year,
				roadAlpha: yearlyData.roadAlpha,
				projectionStart: 'none',
				projectionEnd: 'none',
				projectionPercent: 100,
				projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
				projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
				pointsPerCurve: 120,
				curveSettings: { visible: true, opacity: 0.8, color: [0.4, 0.82, 0.78], tubeRadius: 1000 },
			});
			replayCount += 1;
			iterations.push({
				year,
				durationMs: Math.round(performance.now() - startedAt),
				curveCount: context.curveCount,
				replayCount,
				controlPoints: annualSamples?.curves.curveControlPointsEcef.length ?? 0,
			});
			void output;
		}

		return {
			datasetKey: merged.datasetKey,
			years,
			iterations,
			curveCountTotal: iterations.reduce((sum, item) => sum + item.curveCount, 0),
			generatedAtIso: new Date().toISOString(),
		};
	}, {
		baseUrl: page.url(),
		syntheticFiles,
	});

	mkdirSync(reportRoot, { recursive: true });
	writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
	writeFileSync(mdPath, [
		'# Curve Year Replay Benchmark',
		'',
		`- dataset: ${report.datasetKey}`,
		`- years: ${report.years.join(', ')}`,
		`- curveCountTotal: ${report.curveCountTotal}`,
		'',
		'## Runs',
		...report.iterations.map((iteration) => `- ${iteration.year}: ${iteration.durationMs}ms, curves ${iteration.curveCount}, replay ${iteration.replayCount}`),
	].join('\n'), 'utf8');

	expect(report.iterations.length).toBeGreaterThan(0);
});
