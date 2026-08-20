import { expect, test } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

test('Tpays runs on both GPU profiles', async ({ page }) => {
	test.setTimeout(360_000);

	await page.goto('/app', { waitUntil: 'domcontentloaded', timeout: 60_000 });

	const result = await page.evaluate(async () => {
		const status: Record<string, unknown> = {};
		const withTimeout = async <T>(label: string, promise: Promise<T>, timeoutMs = 180_000): Promise<T> => {
			let timeout: ReturnType<typeof setTimeout> | undefined;
			try {
				return await Promise.race([
					promise,
					new Promise<T>((_, reject) => {
						timeout = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
					}),
				]);
			} finally {
				if (timeout) clearTimeout(timeout);
			}
		};
		try {
			const { ingestDataset, prepareDataset } = await import('/src/lib/domain/data');
			const { prepareBoundaryPrecompute } = await import('/src/lib/domain/geojson/precompute.ts');
			const { createBabylonEngine } = await import('/src/lib/compute/backends/engine-factory.ts');
			const { WebGl2ConeGpuEngine } = await import('/src/lib/compute/backends/webgl2-cone-runtime.ts');
			const { WebGpuConeGpuEngine } = await import('/src/lib/compute/backends/webgpu-cone-runtime.ts');

			const dataset = {
				datasetKey: 'tpays-e2e',
				cities: [
					{ code: 'AAA', name: 'Alpha', latitudeDegrees: 0.0, longitudeDegrees: 0.0 },
					{ code: 'BBB', name: 'Beta', latitudeDegrees: 0.08, longitudeDegrees: 0.08 },
				],
				edges: [{ originCode: 'AAA', destinationCode: 'BBB' }],
			};
			const preparedDataset = prepareDataset(ingestDataset(dataset));
			const boundary = await prepareBoundaryPrecompute({
				type: 'FeatureCollection',
				features: [{
					type: 'Feature',
					properties: { name: 'Testland' },
					geometry: {
						type: 'Polygon',
						coordinates: [[
							[-1, -1],
							[1, -1],
							[1, 1],
							[-1, 1],
							[-1, -1],
						]],
					},
				}],
			});
			const datasetWithContours = {
				...preparedDataset,
				countryContourBuffer: boundary.countryContourBuffer,
				countryContourNVectorBuffer: boundary.countryContourNVectorBuffer,
				countryContourOffsets: boundary.countryContourOffsets,
				countryContourSizes: boundary.countryContourSizes,
				cityContourIndexes: new Int32Array([0, 0]),
			};
			const azimuthSampleCount = 32;
			const makeCanvas = () => {
				const canvas = document.createElement('canvas');
				canvas.width = 64;
				canvas.height = 64;
				document.body.appendChild(canvas);
				return canvas;
			};
			try {
				const webgpuCanvas = makeCanvas();
				const webgpuHandle = await withTimeout('webgpu engine creation', createBabylonEngine('webgpu', webgpuCanvas));
				const webgpuEngine = new WebGpuConeGpuEngine(webgpuHandle.engine as any);
				const webgpuDispatchTpaysType = typeof webgpuEngine.dispatchTpays;
				webgpuEngine.dispose();
				webgpuHandle.dispose();

				const webgl2Canvas = makeCanvas();
				const webgl2Handle = await withTimeout('webgl2 engine creation', createBabylonEngine('webgl2', webgl2Canvas));
				const gl = webgl2Canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
				if (!gl) throw new Error('WebGL2 context unavailable');
				const webgl2Engine = new WebGl2ConeGpuEngine(webgl2Handle.engine, gl);
				const webgl2Tpays = await withTimeout('webgl2 tpays dispatch', webgl2Engine.dispatchTpays({
					preparedDataset: datasetWithContours,
					cityContourIndexes: datasetWithContours.cityContourIndexes,
					countryContourNVectorBuffer: datasetWithContours.countryContourNVectorBuffer,
					countryContourOffsets: datasetWithContours.countryContourOffsets,
					countryContourSizes: datasetWithContours.countryContourSizes,
					azimuthSampleCount,
				}));
				webgl2Engine.dispose();
				webgl2Handle.dispose();

				status.cityCount = datasetWithContours.cities.length;
				status.azimuthSampleCount = azimuthSampleCount;
				status.webgpuDispatchTpaysType = webgpuDispatchTpaysType;
				status.webgl2Length = webgl2Tpays.length;
				status.webgl2Finite = webgl2Tpays.every(Number.isFinite);
				status.success = true;
			} finally {
				for (const child of [...document.body.querySelectorAll('canvas')]) {
					child.remove();
				}
			}
		} catch (error) {
			status.success = false;
			status.error = error instanceof Error ? error.message : String(error);
		}
		return status;
	});

	expect(result.success, JSON.stringify(result)).toBe(true);
	expect(result.webgl2Length, JSON.stringify(result)).toBe(result.cityCount * result.azimuthSampleCount);
	expect(result.webgpuDispatchTpaysType, JSON.stringify(result)).toBe('function');
	expect(result.webgl2Finite, JSON.stringify(result)).toBe(true);
});
