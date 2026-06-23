<script lang="ts">
	import { tick, onMount } from 'svelte';
	import {
		createAppShellRuntime,
		loadAppDataset,
		loadDatasetCatalog,
		REDUCED_APP_DATASET_KEY,
		type AppDatasetKey,
		type AppShellRuntime,
	} from '$lib/application/app';
	import type { AppRuntimeSession } from '$lib/application/runtime';
	import AppBabylonViewport from '$lib/components/app/AppBabylonViewport.svelte';
	import AppLaunchPanel from '$lib/components/app/AppLaunchPanel.svelte';
	import AppCityPreviewPanel from '$lib/components/app/AppCityPreviewPanel.svelte';
	import AppCountryTextureMixer from '$lib/components/app/AppCountryTextureMixer.svelte';
	import AppDatasetStatusCard from '$lib/components/app/AppDatasetStatusCard.svelte';
	import AppLandingState from '$lib/components/app/AppLandingState.svelte';
	import AppReplayControls from '$lib/components/app/AppReplayControls.svelte';
	import AppProjectionRail from '$lib/components/app/AppProjectionRail.svelte';
	import AppDatasetSummaryModal from '$lib/components/app/AppDatasetSummaryModal.svelte';
	import AppLoadingModal from '$lib/components/app/AppLoadingModal.svelte';
	import type { LoadingIssue, LoadingIssueGroup, LoadingStep } from '$lib/components/app/loading';
	import type { DatasetLoadSummary } from '$lib/components/app/summary';
	import {
		APP_DEFAULT_PROJECTION_SETTINGS,
		APP_PROJECTION_LABELS,
		type AppProjectionMode,
		type ProjectionSettings,
	} from '$lib/application/app';
	import type { AppRuntimeProfile } from '$lib/application/runtime';
	import type {
		AppDatasetLoadEventIssue,
		AppDatasetLoadEventPhase,
		PreparedAppDataset,
	} from '$lib/application/app/load-reduced-dataset';

	interface AppDatasetOption {
		key: AppDatasetKey;
		label: string;
	}

	interface ProfileOption {
		key: AppRuntimeProfile;
		label: string;
	}

	const DEMO_DATASET_OPTION: AppDatasetOption = {
		key: REDUCED_APP_DATASET_KEY,
		label: 'Reduced demo',
	};

	const PROFILE_OPTIONS: readonly ProfileOption[] = [
		{ key: 'webgpu', label: 'WebGPU' },
		{ key: 'webgl2', label: 'WebGL2' },
	];

	let shellRuntime: AppShellRuntime | null = null;
	let runtime = $state<AppRuntimeSession | null>(null);
	let runtimeReady = $state(false);
	let loading = $state(false);
	let loadedDataset = $state<PreparedAppDataset | null>(null);
	let datasetSummary = $state<DatasetLoadSummary | null>(null);
	let summaryOpen = $state(false);
	let loadingSteps = $state<LoadingStep[]>([]);
	let loadingIssues = $state<LoadingIssue[]>([]);
	let selectedYear = $state<number | null>(null);
	let projectionStart = $state<AppProjectionMode>('none');
	let projectionEnd = $state<AppProjectionMode>('none');
	let projectionPercent = $state(100);
	let projectionStartSettings = $state<ProjectionSettings>(APP_DEFAULT_PROJECTION_SETTINGS);
	let projectionEndSettings = $state<ProjectionSettings>(APP_DEFAULT_PROJECTION_SETTINGS);
	let selectedProfile = $state<AppRuntimeProfile>('webgl2');
	let countryMaterialOpacityPercent = $state(100);
	let countryExtrusionPercent = $state(100);
	let selectedDatasetKey = $state<AppDatasetKey>(REDUCED_APP_DATASET_KEY);
	let datasetOptions = $state<AppDatasetOption[]>([DEMO_DATASET_OPTION]);
	let activePanel = $state<'overview' | 'replay' | 'status' | 'cities' | null>(null);

	function formatProjectionSummary(): string {
		return `${APP_PROJECTION_LABELS[projectionStart]} → ${APP_PROJECTION_LABELS[projectionEnd]} at ${projectionPercent}%`;
	}

	function formatDatasetLabel(datasetKey: string): string {
		if (datasetKey === REDUCED_APP_DATASET_KEY) {
			return DEMO_DATASET_OPTION.label;
		}
		return datasetKey;
	}

	function togglePanel(panel: NonNullable<typeof activePanel>): void {
		activePanel = activePanel === panel ? null : panel;
	}

	function setLoadingSteps(activeIndex: number): void {
		loadingSteps = [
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
		];
	}

	function groupLoadingIssues(items: readonly LoadingIssue[]): LoadingIssueGroup[] {
		const groups = new Map<string, LoadingIssue[]>();
		for (const issue of items) {
			const source = issue.source ?? 'general';
			const current = groups.get(source) ?? [];
			current.push(issue);
			groups.set(source, current);
		}

		return Array.from(groups.entries()).map(([source, items]) => ({
			source,
			warnings: items.filter((issue) => issue.level === 'warning').length,
			errors: items.filter((issue) => issue.level === 'error').length,
			totalCount: items.length,
			summaries: Array.from(
				items.reduce((summaryMap, issue) => {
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
				}, new Map<string, { level: 'warning' | 'error'; message: string; count: number }>() )
					.values(),
			)
				.sort((left, right) => right.count - left.count || left.message.localeCompare(right.message))
				.slice(0, 4),
			items: items.slice(0, 20),
		}));
	}

	async function loadSelectedDataset(): Promise<void> {
		if (loading) {
			return;
		}

		loading = true;
		summaryOpen = false;
		datasetSummary = null;
		loadedDataset = null;
		loadingIssues = [];
		setLoadingSteps(0);
		const pendingLoadingIssues: AppDatasetLoadEventIssue[] = [];
		const flushLoadingIssues = async (): Promise<void> => {
			if (pendingLoadingIssues.length === 0) {
				return;
			}
			loadingIssues = [...loadingIssues, ...pendingLoadingIssues];
			pendingLoadingIssues.length = 0;
			await tick();
		};

		try {
			loadedDataset = await loadAppDataset(selectedDatasetKey, async (event: number | AppDatasetLoadEventPhase | AppDatasetLoadEventIssue) => {
				if (typeof event === 'number') {
					setLoadingSteps(event);
				} else if (event.kind === 'phase') {
					await flushLoadingIssues();
					setLoadingSteps(event.phaseIndex);
				} else {
					pendingLoadingIssues.push(event);
				}
			});
			await flushLoadingIssues();
			selectedYear = loadedDataset.yearValues[0] ?? null;
			projectionStart = 'none';
			projectionEnd = 'none';
			projectionPercent = 100;
			projectionStartSettings = APP_DEFAULT_PROJECTION_SETTINGS;
			projectionEndSettings = APP_DEFAULT_PROJECTION_SETTINGS;

			datasetSummary = {
				datasetKey: loadedDataset.appDatasetKey,
				cityCount: loadedDataset.cities.length,
				edgeCount: loadedDataset.edges.length,
				countryCount: loadedDataset.countryCount,
				warningCount: loadingIssues.filter((issue) => issue.level === 'warning').length,
				errorCount: 0,
				warmingReady: runtimeReady,
			};

			setLoadingSteps(5);
			await tick();
		} catch (error) {
			await flushLoadingIssues();
			datasetSummary = {
				datasetKey: selectedDatasetKey,
				cityCount: 0,
				edgeCount: 0,
				countryCount: null,
				warningCount: loadingIssues.filter((issue) => issue.level === 'warning').length,
				errorCount: 1,
				warmingReady: runtimeReady,
			};
			console.error('Dataset loading failed', error);
		} finally {
			await flushLoadingIssues();
			loading = false;
			summaryOpen = true;
		}
	}

	onMount(() => {
		let mounted = true;
		shellRuntime = createAppShellRuntime();
		runtime = shellRuntime.runtime;
		void loadDatasetCatalog(fetch)
			.then((catalog) => {
				if (!mounted) {
					return;
				}
				datasetOptions = [DEMO_DATASET_OPTION, ...catalog.filter((name) => name !== REDUCED_APP_DATASET_KEY).map((name) => ({
					key: name,
					label: formatDatasetLabel(name),
				}))];
				if (!datasetOptions.some((option) => option.key === selectedDatasetKey)) {
					selectedDatasetKey = datasetOptions[0]?.key ?? REDUCED_APP_DATASET_KEY;
				}
			})
			.catch((error) => {
				console.error('Dataset catalog load failed', error);
				if (mounted) {
					datasetOptions = [DEMO_DATASET_OPTION];
					selectedDatasetKey = REDUCED_APP_DATASET_KEY;
				}
			});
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
		<AppBabylonViewport
			dataset={loadedDataset}
			countryGeometries={loadedDataset?.countryGeometries ?? null}
			countryGeojson={loadedDataset?.countryGeojson ?? null}
			countryMaterialOpacity={countryMaterialOpacityPercent / 100}
			countryExtrusionPercent={countryExtrusionPercent}
			activeYear={selectedYear}
			activeProjection={formatProjectionSummary()}
			activeProfile={selectedProfile}
			projectionStart={projectionStart}
			projectionEnd={projectionEnd}
			projectionPercent={projectionPercent}
			projectionStartSettings={projectionStartSettings}
			projectionEndSettings={projectionEndSettings}
		/>

	<AppLaunchPanel
		datasetOptions={datasetOptions}
		profileOptions={PROFILE_OPTIONS}
		selectedDatasetKey={selectedDatasetKey}
		selectedProfile={selectedProfile}
		loading={loading}
		loadedDatasetKey={loadedDataset?.appDatasetKey ?? null}
		onDatasetSelect={(datasetKey) => {
			selectedDatasetKey = datasetKey;
		}}
		onProfileSelect={(profile) => {
			selectedProfile = profile;
		}}
		onLaunch={loadSelectedDataset}
	/>

	<nav class="dock dock-left dock-secondary" aria-label="App commands">
		<button
			type="button"
			class="dock-button"
			title="Application overview"
			aria-label="Application overview"
			aria-pressed={activePanel === 'overview'}
			onclick={() => togglePanel('overview')}
		>
			⌂
		</button>
		<button
			type="button"
			class="dock-button"
			title="Replay controls"
			aria-label="Replay controls"
			aria-pressed={activePanel === 'replay'}
			onclick={() => togglePanel('replay')}
		>
			⟳
		</button>
		<button
			type="button"
			class="dock-button"
			title="Projection controls"
			aria-label="Projection controls"
			aria-pressed="true"
			disabled
		>
			◧
		</button>
	</nav>

	<section class="projection-overlay" aria-label="Projection controls always visible">
		<AppProjectionRail
			floating={true}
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
	</section>

	<AppCountryTextureMixer
		opacityPercent={countryMaterialOpacityPercent}
		extrusionPercent={countryExtrusionPercent}
		onOpacityPercentChange={(value) => {
			countryMaterialOpacityPercent = value;
		}}
		onExtrusionPercentChange={(value) => {
			countryExtrusionPercent = value;
		}}
	/>

	<nav class="dock dock-right" aria-label="Dataset commands">
		<button
			type="button"
			class="dock-button"
			title="Dataset status"
			aria-label="Dataset status"
			aria-pressed={activePanel === 'status'}
			onclick={() => togglePanel('status')}
		>
			ℹ
		</button>
		<button
			type="button"
			class="dock-button"
			title="Prepared cities"
			aria-label="Prepared cities"
			aria-pressed={activePanel === 'cities'}
			onclick={() => togglePanel('cities')}
		>
			◌
		</button>
	</nav>

	{#if activePanel === 'overview'}
		<section class="panel panel-left" aria-label="Application overview">
			<button class="panel-close" type="button" aria-label="Close overview" onclick={() => (activePanel = null)}>×</button>
			<AppLandingState
				runtimeReady={runtimeReady}
				dirtyTickThreshold={runtime?.computeSession.dirtyTickThreshold ?? 0}
				datasetKey={loadedDataset?.datasetKey ?? null}
				activeYear={selectedYear}
				activeProjection={formatProjectionSummary()}
				activeProfile={selectedProfile}
			/>
		</section>
	{/if}

	{#if activePanel === 'replay'}
		<section class="panel panel-left" aria-label="Replay controls">
			<button class="panel-close" type="button" aria-label="Close replay controls" onclick={() => (activePanel = null)}>×</button>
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
		</section>
	{/if}

	{#if activePanel === 'status'}
		<section class="panel panel-left" aria-label="Dataset status">
			<button class="panel-close" type="button" aria-label="Close dataset status" onclick={() => (activePanel = null)}>×</button>
			<AppDatasetStatusCard
				summary={datasetSummary}
				onShowDetails={() => {
					summaryOpen = true;
				}}
				onReload={loadSelectedDataset}
			/>
		</section>
	{/if}

	{#if activePanel === 'cities'}
		<section class="panel panel-right" aria-label="Prepared cities">
			<button class="panel-close" type="button" aria-label="Close city preview" onclick={() => (activePanel = null)}>×</button>
			<AppCityPreviewPanel dataset={loadedDataset} />
		</section>
	{/if}

		<AppLoadingModal
		open={loading}
		title="Loading dataset"
		steps={loadingSteps}
		issues={loadingIssues}
		issueGroups={groupLoadingIssues(loadingIssues)}
		dataTestId="dataset-loading-modal"
	/>
	<AppDatasetSummaryModal
		open={summaryOpen}
		summary={datasetSummary}
		title="Dataset summary"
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
		position: fixed;
		inset: 0;
		overflow: hidden;
	}

	.dock {
		position: fixed;
		z-index: 5;
		display: grid;
		gap: 0.55rem;
		padding: 0.7rem;
		border-radius: 1rem;
		background: rgba(8, 12, 16, 0.34);
		backdrop-filter: blur(0.55rem);
		border: 1px solid rgba(138, 168, 178, 0.12);
	}

	.dock-left {
		top: 1rem;
		left: 1rem;
	}

	.dock-secondary {
		top: auto;
		left: 1rem;
		bottom: 1rem;
	}

	.dock-right {
		top: 1rem;
		right: 1rem;
	}

	.dock-button {
		width: 2.45rem;
		height: 2.45rem;
		border: 1px solid rgba(138, 168, 178, 0.22);
		border-radius: 999px;
		background: rgba(8, 12, 16, 0.72);
		color: #d7ecec;
		font: inherit;
		font-size: 1rem;
		cursor: pointer;
		box-shadow: 0 0.6rem 1rem rgba(0, 0, 0, 0.18);
	}

	.dock-button:disabled {
		opacity: 0.7;
		cursor: progress;
	}

	.dock-button[aria-pressed='true'] {
		border-color: rgba(136, 214, 210, 0.6);
		background: rgba(136, 214, 210, 0.16);
	}

	.panel {
		position: fixed;
		z-index: 6;
		max-width: min(42rem, calc(100vw - 7rem));
		max-height: calc(100vh - 2rem);
		overflow: auto;
		padding: 0.35rem;
		border-radius: 1.15rem;
		background: rgba(6, 10, 14, 0.44);
		backdrop-filter: blur(0.55rem);
		border: 1px solid rgba(138, 168, 178, 0.12);
	}

	.panel-left {
		left: 1rem;
		top: 4rem;
	}

	.panel-right {
		right: 1rem;
		top: 4rem;
	}

	.projection-overlay {
		position: fixed;
		z-index: 5;
		right: 0;
		top: 1rem;
		pointer-events: auto;
	}

	.panel-close {
		position: sticky;
		top: 0;
		margin-left: auto;
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 0;
		border-radius: 999px;
		background: rgba(8, 12, 16, 0.9);
		color: #e8f2f2;
		font: inherit;
		cursor: pointer;
	}

	:global(body) {
		overflow: hidden;
	}
</style>
