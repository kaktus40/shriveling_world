<script lang="ts">
	import { onMount } from 'svelte';
	import AppControlPanel from '$lib/components/app/AppControlPanel.svelte';
	import AppModuleDock from '$lib/components/app/AppModuleDock.svelte';
	import type { AppModuleKey } from '$lib/components/app/app-modules';
	import AppMeasurementPanel from '$lib/components/app/AppMeasurementPanel.svelte';
	import AppMeasurementViewport from '$lib/components/app/AppMeasurementViewport.svelte';
	import AppLoadingModal from '$lib/components/app/AppLoadingModal.svelte';
	import AppQueryPanel from '$lib/components/app/AppQueryPanel.svelte';
	import AppProjectionRail from '$lib/components/app/AppProjectionRail.svelte';
	import AppYearRail from '$lib/components/app/AppYearRail.svelte';
import AppViewport from '$lib/components/app/AppViewport.svelte';
import { primeComputeRuntime } from '$lib/application/runtime';
	import {
		loadAppPageState,
		type AppPageState,
		type AppCameraMode,
		type AppProjectionMode,
	} from '$lib/application/app';
	import { APP_DEFAULT_PROJECTION_SETTINGS, type ProjectionSettings } from '$lib/application/app/projection';
	import { installAppE2eApi } from '$lib/application/app/testing';
	import { createWorkspaceComputeSession } from '$lib/application/workspace';
	import {
		buildAppMeasurementSummary,
		createDefaultAppMeasurementSelection,
		resetAppMeasurementSelection,
		setAppMeasurementFocusCity,
		setAppMeasurementLocalRotation,
		setAppMeasurementSlot,
		type AppMeasurementSelection,
		type AppMeasurementSummary,
	} from '$lib/application/app/measurement';
	import { collectAppQueryMatchedCityIndexes } from '$lib/application/app/query';
	import { loadAppSceneCompute } from '$lib/application/app/compute';
	import { createReplayScheduler } from '$lib/application/replay';
	import type { ComputeProfile, ComputeProgressEvent, ComputeStage } from '$lib/compute';
	import {
		createDefaultQueryTree,
		createQueryController,
		createQueryWorkerClient,
		type QueryExecutionResult,
		type QueryWorkerClient,
		type QueryController,
	} from '$lib/application/query';
	import type { QueryNode } from '$lib/domain/query';
import type { WorkspaceComputeResult } from '$lib/application/workspace';
import type { WorkspaceCitySummary } from '$lib/application/workspace';
import type { AppSceneStats } from '$lib/application/app/scene';

	interface AppLoadingStep {
		readonly title: string;
		readonly detail: string;
	}

	const APP_LOADING_STEPS: readonly AppLoadingStep[] = [
		{
			title: 'Confirm dataset',
			detail: 'Freeze the selected dataset choice before loading starts.',
		},
		{
			title: 'Read dataset archive',
			detail: 'Fetch the archive and extract the dataset payload from storage.',
		},
		{
			title: 'Build workspace snapshot',
			detail: 'Recreate the city graph, yearly selections, and query snapshot from the dataset.',
		},
		{
			title: 'Reset transient tools',
			detail: 'Clear measurement, query, and camera state before compute results are rebuilt.',
		},
		{
			title: 'Run initial compute',
			detail: 'Execute the active year and projection mix on the selected profile.',
		},
		{
			title: 'Assemble render payloads',
			detail: 'Convert compute results into Babylon-ready geometry, textures, and labels.',
		},
	];

	const LOAD_STAGE_STEP_INDEX: Partial<Record<ComputeStage, number>> = {
		'csv-ingestion': 1,
		'dataset-manifest': 1,
		'base-network-assembly': 2,
		'prepared-dataset': 2,
		'static-town-precompute': 4,
		'dynamic-town-precompute': 4,
		'raw-cones-precompute': 4,
		'cone-intersections-precompute': 4,
		'geojson-boundary-precompute': 4,
		'geojson-boundary-raycast': 4,
		'final-countries-precompute': 4,
		'final-cones-precompute': 4,
		'final-curves-precompute': 4,
	};

	export let data: {
		datasets: string[];
	};

	let appState: AppPageState | null = null;
	let workspaceCompute: WorkspaceComputeResult | null = null;
	let selectedDataset = '';
	let pendingDataset = '';
	let selectedYear = 0;
	let selectedCityIndex = 0;
	let cameraMode: AppCameraMode = 'orbit';
	let selectedComputeProfile: ComputeProfile = 'webgpu';
	let projectionStart: AppProjectionMode = 'none';
	let projectionEnd: AppProjectionMode = 'none';
	let projectionPercent = 100;
	let projectionStartSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	let projectionEndSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	let showCityLabels = false;
	let queryTree: QueryNode | null = null;
	let queryResult: QueryExecutionResult | null = null;
	let queryError = '';
	let queryLoading = false;
	let queryWorker: QueryWorkerClient | null = null;
	let queryController: QueryController | null = null;
	let measurementSelection: AppMeasurementSelection = createDefaultAppMeasurementSelection(0);
	let loading = false;
	let loadingStatus = '';
	let warmingYear: number | null = null;
	let errorMessage = '';
	let selectedCity: WorkspaceCitySummary | null = null;
	let selectedYearLabel: number | string = '';
	let computeRequestId = 0;
	let queryMatchedCityIndexes: readonly number[] = [];
	let queryCityIds: readonly number[] = [];
	let queryCityCodes: readonly number[] = [];
	let measurementSummary: AppMeasurementSummary | null = null;
	let activeModule: AppModuleKey | null = null;
	let loadingStepIndex = -1;
	let loadingStepDetail = '';
	let appSceneStats: AppSceneStats | null = null;

	let computeSession = createWorkspaceComputeSession();
	const appComputeReplay = createReplayScheduler(() => {
		if (!appState) {
			return;
		}
		return reloadAppCompute(appState, selectedYear);
	});
	$: queryMatchedCityIndexes = collectAppQueryMatchedCityIndexes(queryResult);
	$: queryCityIds = appState?.cities.map((city) => city.cityId) ?? [];
	$: queryCityCodes = appState?.cities.map((city) => city.cityCode) ?? [];
	$: measurementSummary = buildAppMeasurementSummary(appState, measurementSelection);

	function setLoadingStep(stepIndex: number, detail?: string): void {
		loadingStepIndex = stepIndex;
		loadingStepDetail = detail ?? APP_LOADING_STEPS[stepIndex]?.detail ?? '';
		loadingStatus = APP_LOADING_STEPS[stepIndex]?.title ?? '';
	}

	function handleComputeProgress(event: ComputeProgressEvent): void {
		if (!loading) {
			return;
		}
		const stepIndex = LOAD_STAGE_STEP_INDEX[event.stage];
		if (stepIndex === undefined) {
			return;
		}
		const baseDetail = APP_LOADING_STEPS[stepIndex]?.detail ?? '';
		const statusPrefix = event.status === 'started' ? 'In progress' : 'Completed';
		setLoadingStep(stepIndex, `${statusPrefix}: ${event.detail || baseDetail}`);
	}

	onMount(() => {
		queryWorker = createQueryWorkerClient();
		// restore persisted compute profile selection if present
		try {
			const stored = localStorage.getItem('computeProfile');
			if (stored === 'webgl2' || stored === 'webgpu') {
				selectedComputeProfile = stored;
			}
		} catch {}
		void primeComputeRuntime(computeSession);
		queryController = createQueryController({
			getQueryWorker: () => queryWorker,
			getQuerySnapshot: () => appState?.querySnapshot ?? null,
			getQueryTree: () => queryTree,
			setQueryTree: (next) => {
				queryTree = next;
			},
			setQueryResult: (next) => {
				queryResult = next;
				queryError = '';
			},
			setQueryError: (next) => {
				queryError = next;
			},
		});
		const disposeAppE2e = installAppE2eApi({
			setDataset: async (dataset: string) => {
				handleDatasetChange(dataset);
			},
			setComputeProfile: async (profile: ComputeProfile) => {
				handleComputeProfileChange(profile);
			},
			setActiveModule: async (module: AppModuleKey | null) => {
				activeModule = module;
			},
			setYear: async (year: number) => {
				handleYearChange(year);
			},
			setProjection: async (start: AppProjectionMode, end: AppProjectionMode, percent: number) => {
				handleProjectionStartChange(start);
				handleProjectionEndChange(end);
				handleProjectionPercentChange(percent);
			},
			setCameraMode: async (mode: AppCameraMode) => {
				handleCameraModeChange(mode);
			},
			getSceneStats: () => appSceneStats,
		});

		return () => {
			void computeSession.dispose();
			appComputeReplay.dispose();
			disposeAppE2e();
			queryController?.dispose();
			queryController = null;
			queryWorker?.terminate();
			queryWorker = null;
		};
	});

	async function reloadApp(datasetName: string = pendingDataset): Promise<void> {
		if (!datasetName) {
			return;
		}

		loading = true;
		setLoadingStep(0, `Validating ${datasetName} and locking the selection.`);
		warmingYear = null;
		errorMessage = '';
		try {
			setLoadingStep(1, `Reading ${datasetName} and extracting the archived dataset.`);
			const loaded = await loadAppPageState(fetch, datasetName);
			setLoadingStep(2, 'Rebuilding the workspace snapshot, city graph, and query inputs.');
			appState = loaded;
			selectedDataset = datasetName;
			pendingDataset = datasetName;
			selectedYear = loaded.selection.year;
			selectedCityIndex = loaded.selection.cityIndex;
			cameraMode = loaded.selection.cameraMode;
			selectedComputeProfile = loaded.selection.computeProfile;
			projectionStart = loaded.selection.projectionStart;
			projectionEnd = loaded.selection.projectionEnd;
			projectionPercent = loaded.selection.projectionPercent;
			projectionStartSettings = loaded.selection.projectionStartSettings;
			projectionEndSettings = loaded.selection.projectionEndSettings;
			showCityLabels = loaded.selection.showCityLabels;
			queryTree = createDefaultQueryTree(loaded.querySnapshot.fields);
			measurementSelection = createDefaultAppMeasurementSelection(loaded.selection.cityIndex);
			queryResult = null;
			queryError = '';
			queryController?.reset();
			setLoadingStep(3, 'Resetting measurement, query, and camera state.');
			await reloadAppCompute(loaded, selectedYear);
		} catch (error) {
			appState = null;
			workspaceCompute = null;
			queryTree = null;
			queryResult = null;
			queryError = '';
			errorMessage = error instanceof Error ? error.message : String(error);
		} finally {
			loading = false;
			loadingStatus = '';
			loadingStepIndex = -1;
			loadingStepDetail = '';
		}
	}

	async function reloadAppCompute(state: AppPageState, year: number): Promise<void> {
		const requestId = ++computeRequestId;
		warmingYear = year;
		errorMessage = '';
		try {
			const loadedCompute = await loadAppSceneCompute(state.workspace, {
				profile: selectedComputeProfile,
				year,
				projectionStart,
				projectionEnd,
				projectionPercent,
				projectionStartSettings,
				projectionEndSettings,
				onProgress: handleComputeProgress,
			}, computeSession);
			if (requestId !== computeRequestId) {
				return;
			}
			workspaceCompute = loadedCompute;
		} catch (error) {
			if (requestId !== computeRequestId) {
				return;
			}
			workspaceCompute = null;
			errorMessage = error instanceof Error ? error.message : String(error);
		} finally {
			if (requestId === computeRequestId) {
				warmingYear = null;
			}
		}
	}

	function handleDatasetChange(next: string): void {
		pendingDataset = next;
	}

	function handleDatasetValidate(): void {
		void reloadApp(pendingDataset);
	}

	function handleYearChange(next: number): void {
		if (next === selectedYear) {
			return;
		}
		selectedYear = next;
		appComputeReplay.request();
	}

	function handleCityIndexChange(next: number): void {
		selectedCityIndex = next;
		measurementSelection = setAppMeasurementFocusCity(measurementSelection, next);
		cameraMode = 'inspect';
	}

	function handleCameraModeChange(next: AppCameraMode): void {
		cameraMode = next;
	}

	function handleComputeProfileChange(next: ComputeProfile): void {
		if (next === selectedComputeProfile) {
			return;
		}
		selectedComputeProfile = next;
		// persist user's choice
		try { localStorage.setItem('computeProfile', next); } catch {}
		appComputeReplay.request();
	}

	function handleProjectionStartChange(next: AppProjectionMode): void {
		projectionStart = next;
		appComputeReplay.request();
	}

	function handleProjectionEndChange(next: AppProjectionMode): void {
		projectionEnd = next;
		appComputeReplay.request();
	}

	function handleProjectionPercentChange(next: number): void {
		projectionPercent = next;
		appComputeReplay.request();
	}

	function handleProjectionStartSettingsChange(next: ProjectionSettings): void {
		projectionStartSettings = next;
	}

	function handleProjectionEndSettingsChange(next: ProjectionSettings): void {
		projectionEndSettings = next;
	}

	function handleShowCityLabelsChange(next: boolean): void {
		showCityLabels = next;
	}

	function handleModuleSelect(nextModule: AppModuleKey): void {
		activeModule = activeModule === nextModule ? null : nextModule;
	}

	function handleMeasurementSetPoint(slot: 'a' | 'b' | 'c'): void {
		measurementSelection = setAppMeasurementSlot(measurementSelection, slot, selectedCityIndex);
	}

	function handleMeasurementClearPoint(slot: 'a' | 'b' | 'c'): void {
		measurementSelection = setAppMeasurementSlot(measurementSelection, slot, null);
	}

	function handleMeasurementCenterOnSelectedCity(): void {
		measurementSelection = setAppMeasurementFocusCity(measurementSelection, selectedCityIndex);
		cameraMode = 'inspect';
	}

	function handleMeasurementRotationChange(next: number): void {
		measurementSelection = setAppMeasurementLocalRotation(measurementSelection, next);
	}

	function resetMeasurementTools(): void {
		measurementSelection = resetAppMeasurementSelection(selectedCityIndex);
	}

	async function handleQueryRun(): Promise<void> {
		if (!queryController) {
			return;
		}
		queryLoading = true;
		try {
			await queryController.execute();
		} finally {
			queryLoading = false;
		}
	}

	function handleQueryReset(): void {
		queryController?.reset();
	}

	function handleQueryChange(path: number[], nextNode: QueryNode): void {
		queryController?.update(path, nextNode);
	}

	function handleQueryDelete(path: number[]): void {
		queryController?.remove(path);
	}

	function handleQueryInsert(path: number[], child: QueryNode): void {
		queryController?.insert(path, child);
	}

	function handleQueryMove(path: number[], direction: -1 | 1): void {
		queryController?.move(path, direction);
	}

	function handleQueryCitySelect(cityIndex: number): void {
		selectedCityIndex = cityIndex;
		measurementSelection = setAppMeasurementFocusCity(measurementSelection, cityIndex);
		cameraMode = 'inspect';
	}

	function resetScene(): void {
		pendingDataset = selectedDataset || appState?.selection.datasetName || pendingDataset;
		selectedYear = appState?.selection.year ?? selectedYear;
		selectedCityIndex = appState?.selection.cityIndex ?? selectedCityIndex;
		cameraMode = appState?.selection.cameraMode ?? 'orbit';
		selectedComputeProfile = appState?.selection.computeProfile ?? selectedComputeProfile;
		projectionStart = appState?.selection.projectionStart ?? projectionStart;
		projectionEnd = appState?.selection.projectionEnd ?? projectionEnd;
		projectionPercent = appState?.selection.projectionPercent ?? projectionPercent;
		projectionStartSettings = appState?.selection.projectionStartSettings ?? projectionStartSettings;
		projectionEndSettings = appState?.selection.projectionEndSettings ?? projectionEndSettings;
		showCityLabels = appState?.selection.showCityLabels ?? showCityLabels;
		measurementSelection = resetAppMeasurementSelection(selectedCityIndex);
		appComputeReplay.request();
	}

	$: selectedCity =
		appState?.cities.find((city: WorkspaceCitySummary) => city.cityIndex === selectedCityIndex) ??
		null;
	$: selectedYearLabel = selectedYear || appState?.selection.year || '';
</script>

<svelte:head>
	<title>Application</title>
</svelte:head>

<div class="app-shell">
	<AppViewport
		{appState}
		{workspaceCompute}
		{selectedYear}
		{selectedYearLabel}
		{selectedCityIndex}
		{cameraMode}
		{selectedComputeProfile}
		{projectionStart}
		{projectionEnd}
		{projectionPercent}
		{projectionStartSettings}
		{projectionEndSettings}
		{warmingYear}
		{measurementSelection}
		{showCityLabels}
		{queryMatchedCityIndexes}
			{loading}
			{loadingStatus}
			{selectedCity}
			onSceneStatsChange={(stats) => {
				appSceneStats = stats;
			}}
			onCityIndexChange={handleCityIndexChange}
			onYearChange={handleYearChange}
			onCameraModeChange={handleCameraModeChange}
		/>

	<div class="chrome">
		<AppModuleDock activeModule={activeModule} onSelect={handleModuleSelect} />

		<AppYearRail
			yearOptions={appState?.yearOptions ?? []}
			{selectedYear}
			{loading}
			{warmingYear}
			onYearChange={handleYearChange}
		/>

		<AppControlPanel
			open={activeModule === 'scene'}
			{appState}
			datasets={data.datasets}
			{selectedDataset}
			{pendingDataset}
			{selectedCityIndex}
			{cameraMode}
			{selectedComputeProfile}
			{projectionStart}
			{projectionEnd}
			{projectionPercent}
			{showCityLabels}
			{loading}
			{loadingStatus}
			{selectedCity}
			onDatasetChange={handleDatasetChange}
			onDatasetValidate={handleDatasetValidate}
			onCityIndexChange={handleCityIndexChange}
			onCameraModeChange={handleCameraModeChange}
			onComputeProfileChange={handleComputeProfileChange}
			onShowCityLabelsChange={handleShowCityLabelsChange}
			onResetScene={resetScene}
		/>

		<AppMeasurementPanel
			open={activeModule === 'measurement'}
			{selectedCityIndex}
			{selectedCity}
			{measurementSelection}
			{measurementSummary}
			{loading}
			onSetPoint={handleMeasurementSetPoint}
			onClearPoint={handleMeasurementClearPoint}
			onCenterOnSelectedCity={handleMeasurementCenterOnSelectedCity}
			onRotationChange={handleMeasurementRotationChange}
			onReset={resetMeasurementTools}
		/>

		<AppQueryPanel
			open={activeModule === 'query'}
			querySnapshot={appState?.querySnapshot ?? null}
			{queryTree}
			{queryResult}
			{queryError}
			{queryLoading}
			{selectedCityIndex}
			cityIds={queryCityIds}
			cityCodes={queryCityCodes}
			onRun={handleQueryRun}
			onReset={handleQueryReset}
			onChange={handleQueryChange}
			onDelete={handleQueryDelete}
			onInsert={handleQueryInsert}
			onMove={handleQueryMove}
			onSelectCityIndex={handleQueryCitySelect}
		/>

		<AppProjectionRail
			{projectionStart}
			{projectionEnd}
			{projectionPercent}
			{projectionStartSettings}
			{projectionEndSettings}
			{loading}
			onProjectionStartChange={handleProjectionStartChange}
			onProjectionEndChange={handleProjectionEndChange}
			onProjectionPercentChange={handleProjectionPercentChange}
			onProjectionStartSettingsChange={handleProjectionStartSettingsChange}
			onProjectionEndSettingsChange={handleProjectionEndSettingsChange}
		/>
	</div>

	<AppLoadingModal
		open={loading}
		title="Loading dataset"
		status={loadingStatus}
		steps={APP_LOADING_STEPS}
		currentStepIndex={loadingStepIndex}
		currentDetail={loadingStepDetail}
	/>

	<AppMeasurementViewport
		measurementSummary={measurementSummary}
		{loading}
		open={activeModule === 'measurement'}
		onFocusPoint={(cityIndex) => {
			selectedCityIndex = cityIndex;
			measurementSelection = setAppMeasurementFocusCity(measurementSelection, cityIndex);
			cameraMode = 'inspect';
		}}
	/>

	{#if errorMessage}
		<div class="error-banner" role="alert">
			<strong>Application error</strong>
			<span>{errorMessage}</span>
		</div>
	{/if}
</div>

<style>
	:global(body) {
		margin: 0;
	}

	.app-shell {
		position: relative;
		min-height: 100vh;
		overflow: hidden;
		--app-left-dock-offset: 4.75rem;
		--app-year-rail-height: 4.75rem;
		--app-projection-rail-width: 12.25rem;
		background:
			radial-gradient(circle at top left, rgba(34, 137, 144, 0.16), transparent 24rem),
			radial-gradient(circle at bottom right, rgba(194, 115, 50, 0.14), transparent 28rem),
			linear-gradient(180deg, #061014 0%, #06090d 100%);
	}

	.chrome {
		position: absolute;
		inset: 0;
		z-index: 2;
		pointer-events: none;
		padding-top: var(--app-year-rail-height);
		box-sizing: border-box;
	}

	.error-banner {
		position: absolute;
		left: 1rem;
		bottom: 1rem;
		z-index: 3;
		display: grid;
		gap: 0.2rem;
		max-width: min(36rem, calc(100vw - 2rem));
		padding: 0.8rem 1rem;
		border-radius: 0.9rem;
		background: rgba(92, 24, 24, 0.9);
		border: 1px solid rgba(255, 164, 164, 0.3);
		color: #ffe7e7;
		box-shadow: 0 0.75rem 1.5rem rgba(0, 0, 0, 0.28);
	}

	.error-banner strong {
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-size: 0.75rem;
	}

	.error-banner span {
		line-height: 1.45;
	}

</style>
