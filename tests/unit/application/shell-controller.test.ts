import { describe, expect, it, vi } from 'vitest';
import { createAppShellController } from '$lib/application/app';
import { loadAppDataset } from '$lib/application/app/dataset-loader';
import type { PreparedAppDataset } from '$lib/application/app/dataset-loader';

vi.mock('$lib/application/app/dataset-loader', () => ({
	loadAppDataset: vi.fn(),
}));

	describe('app shell controller', () => {
	it('requests a year replay after loading a dataset', async () => {
		const loadedDataset = {
			appDatasetKey: 'sample',
			datasetKey: 'sample',
			cities: [],
			edges: [],
			yearValues: [2000, 2001],
			countryCount: 0,
			countryGeometries: [],
			countryGeojson: { type: 'FeatureCollection', features: [] },
			countryContourBuffer: new Float32Array(0),
			countryContourNVectorBuffer: new Float32Array(0),
			countryContourOffsets: new Int32Array(0),
			countryContourSizes: new Int32Array(0),
			cityContourIndexes: new Int32Array(0),
			cityIndexByCode: new Map(),
			cityLonLatRadians: new Float32Array(0),
			scientificTimeline: {
				span: { begin: 2000, end: 2001 },
				years: [2000, 2001],
				yearlyData: new Map(),
				diagnostics: [],
			},
		} satisfies PreparedAppDataset;
		vi.mocked(loadAppDataset).mockResolvedValue(loadedDataset);

		const requestReplay = vi.fn();
		const setSelectedYear = vi.fn();
		const setLoading = vi.fn();
		const setLoadedDataset = vi.fn();
		const setDatasetSummary = vi.fn();
		const setSummaryOpen = vi.fn();
		const setLoadingSteps = vi.fn();
		const setLoadingIssues = vi.fn();
		const appendLoadingIssues = vi.fn();
		const flushLoadingIssues = vi.fn(async () => undefined);
		const state = {
			getSelectedDatasetKey: () => 'sample',
			setSelectedDatasetKey: vi.fn(),
			getSelectedProfile: () => 'webgl2',
			setSelectedProfile: vi.fn(),
			getSelectedYear: () => null,
			setSelectedYear,
			getProjectionStart: () => 'none' as const,
			setProjectionStart: vi.fn(),
			getProjectionEnd: () => 'none' as const,
			setProjectionEnd: vi.fn(),
			getProjectionPercent: () => 100,
			setProjectionPercent: vi.fn(),
			getProjectionStartSettings: () => ({
				globeRadius: 1,
				referenceLongitudeRadians: 0,
				referenceLatitudeRadians: 0,
				referenceHeightMeters: 0,
				standardParallel1Radians: 0,
				standardParallel2Radians: 0,
				zCoefficient: 1,
			}),
			setProjectionStartSettings: vi.fn(),
			getProjectionEndSettings: () => ({
				globeRadius: 1,
				referenceLongitudeRadians: 0,
				referenceLatitudeRadians: 0,
				referenceHeightMeters: 0,
				standardParallel1Radians: 0,
				standardParallel2Radians: 0,
				zCoefficient: 1,
			}),
			setProjectionEndSettings: vi.fn(),
			getCountryMaterialOpacityPercent: () => 100,
			setCountryMaterialOpacityPercent: vi.fn(),
			getCountryExtrusionPercent: () => 5,
			setCountryExtrusionPercent: vi.fn(),
			getRuntimeReady: () => true,
			getLoading: () => false,
			setLoading,
			setLoadingSteps,
			setLoadingIssues,
			appendLoadingIssues,
			flushLoadingIssues,
			setSummaryOpen,
			setLoadedDataset,
			setDatasetSummary,
			requestReplay,
		};

		const controller = createAppShellController(state);
		const loadPromise = controller.loadSelectedDataset();
		await loadPromise;

		expect(setSelectedYear).toHaveBeenCalledWith(2000);
		expect(requestReplay).toHaveBeenCalledWith({ yearChanged: true });
	});
});
