import { tick } from 'svelte';
import { APP_DEFAULT_PROJECTION_SETTINGS, APP_PROJECTION_LABELS } from './projection';
import { type AppDatasetKey, type PreparedAppDataset } from './dataset-loader';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import type { LoadingIssue, LoadingIssueGroup, LoadingStep } from '$lib/components/app/loading';
import type { DatasetLoadSummary } from '$lib/components/app/summary';
import type {
	AppDatasetLoadEventIssue,
	AppDatasetLoadEventPhase,
} from './dataset-loader';

/** Mutable page state owned by the application shell controller. */
export interface AppShellControllerState {
	getSelectedDatasetKey(): AppDatasetKey;
	setSelectedDatasetKey(datasetKey: AppDatasetKey): void;
	getSelectedProfile(): string;
	setSelectedProfile(profile: string): void;
	getSelectedYear(): number | null;
	setSelectedYear(year: number | null): void;
	getProjectionStart(): AppProjectionMode;
	setProjectionStart(projection: AppProjectionMode): void;
	getProjectionEnd(): AppProjectionMode;
	setProjectionEnd(projection: AppProjectionMode): void;
	getProjectionPercent(): number;
	setProjectionPercent(percent: number): void;
	getProjectionStartSettings(): ProjectionSettings;
	setProjectionStartSettings(settings: ProjectionSettings): void;
	getProjectionEndSettings(): ProjectionSettings;
	setProjectionEndSettings(settings: ProjectionSettings): void;
	getCountryMaterialOpacityPercent(): number;
	setCountryMaterialOpacityPercent(percent: number): void;
	getCountryExtrusionPercent(): number;
	setCountryExtrusionPercent(percent: number): void;
	getRuntimeReady(): boolean;
	getLoading(): boolean;
	setLoading(loading: boolean): void;
	setLoadingSteps(steps: LoadingStep[]): void;
	setLoadingIssues(issues: LoadingIssue[]): void;
	appendLoadingIssues(issues: AppDatasetLoadEventIssue[]): void;
	flushLoadingIssues(): Promise<void>;
	setSummaryOpen(open: boolean): void;
	setLoadedDataset(dataset: PreparedAppDataset | null): void;
	setDatasetSummary(summary: DatasetLoadSummary | null): void;
	requestReplay(input: {
		datasetChanged?: boolean;
		yearChanged?: boolean;
		projectionChanged?: boolean;
		profileChanged?: boolean;
		countryExtrusionChanged?: boolean;
		angularPrecisionChanged?: boolean;
		restrictionModeChanged?: boolean;
		coneVisibilityChanged?: boolean;
	}): void | Promise<void>;
}

/** Public controller surface for the application shell. */
export interface AppShellController {
	formatProjectionSummary(): string;
	formatDatasetLabel(datasetKey: string): string;
	groupLoadingIssues(items: readonly LoadingIssue[]): LoadingIssueGroup[];
	loadSelectedDataset(): Promise<void>;
}

/** Creates the shell controller used by the `app` page. */
export function createAppShellController(state: AppShellControllerState): AppShellController {
	function setLoadingSteps(activeIndex: number): void {
		state.setLoadingSteps([
			{
				label: 'Resolve source',
				detail: 'Locate the selected dataset archive and the country boundary payload.',
				state: activeIndex > 0 ? 'done' : activeIndex === 0 ? 'active' : 'pending',
			},
			{
				label: 'Ingest records',
				detail: 'Normalize city and edge rows into a stable in-memory snapshot.',
				state: activeIndex > 1 ? 'done' : activeIndex === 1 ? 'active' : 'pending',
			},
			{
				label: 'Prepare runtime seed',
				detail: 'Build the stable indices and yearly cache inputs for later stages.',
				state: activeIndex > 2 ? 'done' : activeIndex === 2 ? 'active' : 'pending',
			},
			{
				label: 'Load country GeoJSON',
				detail: 'Parse the boundary collection used to generate the Babylon country meshes.',
				state: activeIndex > 3 ? 'done' : activeIndex === 3 ? 'active' : 'pending',
			},
			{
				label: 'Triangulate countries',
				detail: 'Generate the render-ready contours and intermediate triangulation points.',
				state: activeIndex > 4 ? 'done' : activeIndex === 4 ? 'active' : 'pending',
			},
			{
				label: 'Finalize handoff',
				detail: 'Publish the prepared dataset to the persistent render runtime.',
				state: activeIndex > 5 ? 'done' : activeIndex === 5 ? 'active' : 'pending',
			},
		]);
	}

	function formatProjectionSummary(): string {
		return `${APP_PROJECTION_LABELS[state.getProjectionStart()]} → ${APP_PROJECTION_LABELS[state.getProjectionEnd()]} at ${state.getProjectionPercent()}%`;
	}

	function formatDatasetLabel(datasetKey: string): string {
		return datasetKey;
	}

	function groupLoadingIssues(items: readonly LoadingIssue[]): LoadingIssueGroup[] {
		const groups = new Map<string, LoadingIssue[]>();
		for (const issue of items) {
			const source = issue.source ?? 'general';
			const current = groups.get(source) ?? [];
			current.push(issue);
			groups.set(source, current);
		}

		return Array.from(groups.entries()).map(([source, groupedItems]) => ({
			source,
			warnings: groupedItems.filter((issue) => issue.level === 'warning').length,
			errors: groupedItems.filter((issue) => issue.level === 'error').length,
			totalCount: groupedItems.length,
			summaries: Array.from(
				groupedItems.reduce((summaryMap, issue) => {
					const summaryKey = `${issue.level}::${issue.message}`;
					const current = summaryMap.get(summaryKey);
					if (current) {
						current.count += 1;
						return summaryMap;
					}
					summaryMap.set(summaryKey, {
						level: issue.level,
						message: issue.message,
						count: 1,
					});
					return summaryMap;
				}, new Map<string, { level: 'warning' | 'error'; message: string; count: number }>() ).values(),
			)
				.sort((left, right) => right.count - left.count || left.message.localeCompare(right.message))
				.slice(0, 4),
			items: groupedItems.slice(0, 20),
		}));
	}

	async function loadSelectedDataset(): Promise<void> {
		if (state.getLoading()) {
			return;
		}
		state.setLoading(true);
		state.setSummaryOpen(false);
		state.setDatasetSummary(null);
		state.setLoadedDataset(null);
		state.setLoadingIssues([]);
		setLoadingSteps(0);
		let loadedDataset: PreparedAppDataset | null = null;

		try {
			const pendingLoadingIssues: AppDatasetLoadEventIssue[] = [];
			const flushLoadingIssues = async (): Promise<void> => {
				if (pendingLoadingIssues.length === 0) {
					return;
				}
				state.appendLoadingIssues(pendingLoadingIssues);
				pendingLoadingIssues.length = 0;
			};

			const { loadAppDataset } = await import('./dataset-loader');
			console.log('[SNIFFER] shell: loadAppDataset START');
			loadedDataset = await loadAppDataset(state.getSelectedDatasetKey(), async (event: number | AppDatasetLoadEventPhase | AppDatasetLoadEventIssue) => {
				if (typeof event === 'number') {
					setLoadingSteps(event);
					return;
				}
				if (event.kind === 'phase') {
					await flushLoadingIssues();
					setLoadingSteps(event.phaseIndex);
					return;
				}
				pendingLoadingIssues.push(event);
			});
			console.log('[SNIFFER] shell: loadAppDataset DONE, cities=', loadedDataset.cities.length, 'years=', loadedDataset.yearValues.length);
			await flushLoadingIssues();
			state.setDatasetSummary({
				datasetKey: loadedDataset.appDatasetKey,
				cityCount: loadedDataset.cities.length,
				edgeCount: loadedDataset.edges.length,
				countryCount: loadedDataset.countryCount,
				warningCount: 0,
				errorCount: 0,
				warmingReady: state.getRuntimeReady(),
			});
			setLoadingSteps(5);
			console.log('[SNIFFER] shell: setLoadingSteps(5) done');
		} catch (error) {
			console.error('[SNIFFER] shell: loadAppDataset FAILED', error);
			state.setDatasetSummary({
				datasetKey: state.getSelectedDatasetKey(),
				cityCount: 0,
				edgeCount: 0,
				countryCount: null,
				warningCount: 0,
				errorCount: 1,
				warmingReady: state.getRuntimeReady(),
			});
			console.error('Dataset loading failed', error);
		} finally {
			console.log('[SNIFFER] shell: finally block START');
			state.setLoadedDataset(loadedDataset);
			state.setSelectedYear(loadedDataset?.yearValues[0] ?? null);
			if (loadedDataset?.yearValues[0] !== undefined) {
				console.log('[SNIFFER] shell: requestReplay START');
				state.requestReplay({ yearChanged: true });
				console.log('[SNIFFER] shell: requestReplay DONE');
			}
			state.setProjectionStart('none');
			state.setProjectionEnd('none');
			state.setProjectionPercent(100);
			state.setProjectionStartSettings(APP_DEFAULT_PROJECTION_SETTINGS);
			state.setProjectionEndSettings(APP_DEFAULT_PROJECTION_SETTINGS);
			if (state.getSelectedProfile() !== 'webgpu' && state.getSelectedProfile() !== 'webgl2') {
				state.setSelectedProfile('webgl2');
			}
			state.setLoading(false);
			console.log('[SNIFFER] shell: setLoading(false) DONE');
			state.setSummaryOpen(true);
			setTimeout(() => {
				state.setSummaryOpen(false);
			}, 1000);
			console.log('[SNIFFER] shell: finally block END');
		}
	}

	return {
		formatProjectionSummary,
		formatDatasetLabel,
		groupLoadingIssues,
		loadSelectedDataset,
	};
}
