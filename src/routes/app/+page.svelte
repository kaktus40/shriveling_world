<script lang="ts">
	import { tick, onMount } from 'svelte';
	import {
		createAppShellRuntime,
		loadReducedAppDataset,
		type AppShellRuntime,
	} from '$lib/application/app';
	import type { AppRuntimeSession } from '$lib/application/runtime';
	import type { PreparedDataset } from '$lib/domain/data';
	import AppBabylonViewport from '$lib/components/app/AppBabylonViewport.svelte';
	import AppCityPreviewPanel from '$lib/components/app/AppCityPreviewPanel.svelte';
	import AppDatasetStatusCard from '$lib/components/app/AppDatasetStatusCard.svelte';
	import AppLandingState from '$lib/components/app/AppLandingState.svelte';
	import AppReplayControls from '$lib/components/app/AppReplayControls.svelte';
	import AppProjectionRail from '$lib/components/app/AppProjectionRail.svelte';
	import AppDatasetSummaryModal from '$lib/components/app/AppDatasetSummaryModal.svelte';
	import AppLoadingModal from '$lib/components/app/AppLoadingModal.svelte';
	import type { LoadingStep } from '$lib/components/app/loading';
	import type { DatasetLoadSummary } from '$lib/components/app/summary';
	import {
		APP_DEFAULT_PROJECTION_SETTINGS,
		APP_PROJECTION_LABELS,
		type AppProjectionMode,
		type ProjectionSettings,
	} from '$lib/application/app';
	import type { AppRuntimeProfile } from '$lib/application/runtime';

	let shellRuntime: AppShellRuntime | null = null;
	let runtime: AppRuntimeSession | null = null;
	let runtimeReady = false;
	let loading = false;
	let loadedDataset: PreparedDataset | null = null;
	let datasetSummary: DatasetLoadSummary | null = null;
	let summaryOpen = false;
	let loadingSteps: LoadingStep[] = [];
	let selectedYear: number | null = null;
	let projectionStart: AppProjectionMode = 'none';
	let projectionEnd: AppProjectionMode = 'none';
	let projectionPercent = 100;
	let projectionStartSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	let projectionEndSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	let selectedProfile: AppRuntimeProfile = 'webgl2';

	function formatProjectionSummary(): string {
		return `${APP_PROJECTION_LABELS[projectionStart]} → ${APP_PROJECTION_LABELS[projectionEnd]} at ${projectionPercent}%`;
	}

	function setLoadingSteps(activeIndex: number): void {
		loadingSteps = [
			{
				label: 'Validate source',
				detail: 'Check the reduced dataset shape and city references.',
				state: activeIndex > 0 ? 'done' : activeIndex === 0 ? 'active' : 'pending',
			},
			{
				label: 'Ingest records',
				detail: 'Normalize the source records into a stable in-memory snapshot.',
				state: activeIndex > 1 ? 'done' : activeIndex === 1 ? 'active' : 'pending',
			},
			{
				label: 'Prepare runtime seed',
				detail: 'Build the stable indices and yearly cache inputs for later stages.',
				state: activeIndex > 2 ? 'done' : activeIndex === 2 ? 'active' : 'pending',
			},
		];
	}

	async function loadReducedDataset(): Promise<void> {
		if (loading) {
			return;
		}

		loading = true;
		summaryOpen = false;
		datasetSummary = null;
		loadedDataset = null;

		try {
			loadedDataset = await loadReducedAppDataset(async (phaseIndex) => {
				setLoadingSteps(phaseIndex);
				await tick();
			});
			selectedYear = loadedDataset.yearValues[0] ?? null;
			projectionStart = 'none';
			projectionEnd = 'none';
			projectionPercent = 100;
			projectionStartSettings = APP_DEFAULT_PROJECTION_SETTINGS;
			projectionEndSettings = APP_DEFAULT_PROJECTION_SETTINGS;
			selectedProfile = 'webgl2';

			datasetSummary = {
				datasetKey: loadedDataset.datasetKey,
				cityCount: loadedDataset.cities.length,
				edgeCount: loadedDataset.edges.length,
				countryCount: null,
				errorCount: 0,
				warmingReady: runtimeReady,
			};

			setLoadingSteps(3);
			await tick();
		} catch (error) {
			datasetSummary = {
				datasetKey: 'demo-reduced',
				cityCount: 0,
				edgeCount: 0,
				countryCount: null,
				errorCount: 1,
				warmingReady: runtimeReady,
			};
			console.error('Reduced dataset loading failed', error);
		} finally {
			loading = false;
			summaryOpen = true;
		}
	}

	onMount(() => {
		let mounted = true;
		shellRuntime = createAppShellRuntime();
		runtime = shellRuntime.runtime;
		void shellRuntime.runtimeReady.finally(() => {
			if (mounted) {
				runtimeReady = true;
			}
		});
		return () => {
			mounted = false;
			void shellRuntime?.dispose();
			shellRuntime = null;
			runtime = null;
		};
	});
</script>

<svelte:head>
	<title>App</title>
	<meta
		name="description"
		content="Application shell rebuilt around fluid replay, without automatic dataset loading."
	/>
</svelte:head>

<main class="app-shell" aria-label="Application shell">
	<div class="toolbar">
		<button
			class="load-button"
			type="button"
			data-testid="load-reduced-dataset"
			on:click={loadReducedDataset}
			disabled={loading}
		>
			{loading ? 'Loading dataset...' : loadedDataset ? 'Reload reduced dataset' : 'Load reduced dataset'}
		</button>
	</div>

	<AppLandingState
		runtimeReady={runtimeReady}
		dirtyTickThreshold={runtime?.computeSession.dirtyTickThreshold ?? 0}
		datasetKey={loadedDataset?.datasetKey ?? null}
		activeYear={selectedYear}
		activeProjection={formatProjectionSummary()}
		activeProfile={selectedProfile}
	/>

	<AppReplayControls
		years={loadedDataset?.yearValues ?? []}
		selectedYear={selectedYear}
		selectedProfile={selectedProfile}
		onYearChange={(year) => {
			selectedYear = year;
		}}
		onProfileChange={(profile) => {
			selectedProfile = profile;
		}}
	/>

	<AppProjectionRail
		projectionStart={projectionStart}
		projectionEnd={projectionEnd}
		projectionPercent={projectionPercent}
		projectionStartSettings={projectionStartSettings}
		projectionEndSettings={projectionEndSettings}
		onProjectionStartChange={(projection) => {
			projectionStart = projection;
		}}
		onProjectionEndChange={(projection) => {
			projectionEnd = projection;
		}}
		onProjectionPercentChange={(percent) => {
			projectionPercent = percent;
		}}
		onProjectionStartSettingsChange={(settings) => {
			projectionStartSettings = settings;
		}}
		onProjectionEndSettingsChange={(settings) => {
			projectionEndSettings = settings;
		}}
	/>

	<AppDatasetStatusCard
		summary={datasetSummary}
		onShowDetails={() => {
			summaryOpen = true;
		}}
		onReload={loadReducedDataset}
	/>

	<AppBabylonViewport
		dataset={loadedDataset}
		activeYear={selectedYear}
		activeProjection={formatProjectionSummary()}
		activeProfile={selectedProfile}
	/>

	<AppCityPreviewPanel dataset={loadedDataset} />

	<AppLoadingModal
		open={loading}
		title="Loading reduced dataset"
		steps={loadingSteps}
		dataTestId="dataset-loading-modal"
	/>
	<AppDatasetSummaryModal
		open={summaryOpen}
		summary={datasetSummary}
		title="Reduced dataset summary"
		dataTestId="dataset-summary-modal"
		onClose={() => {
			summaryOpen = false;
		}}
	/>
</main>

<style>
	:global(body) {
		margin: 0;
		font-family:
			Inter,
			Segoe UI,
			system-ui,
			sans-serif;
		background:
			radial-gradient(circle at top left, rgba(34, 137, 144, 0.16), transparent 24rem),
			linear-gradient(180deg, #061014 0%, #06090d 100%);
		color: #e8f2f2;
	}

	.app-shell {
		min-height: 100vh;
		display: grid;
		grid-template-rows: auto 1fr;
		gap: 1rem;
		padding: 2rem;
	}

	.toolbar {
		display: flex;
		justify-content: flex-end;
	}

	.load-button {
		padding: 0.8rem 1.1rem;
		border: 0;
		border-radius: 999px;
		background: rgba(136, 214, 210, 0.18);
		color: #d7ecec;
		font: inherit;
		cursor: pointer;
	}

	.load-button:disabled {
		opacity: 0.7;
		cursor: progress;
	}
</style>
