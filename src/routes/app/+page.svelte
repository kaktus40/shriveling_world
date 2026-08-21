<script lang="ts">
	import { tick, onMount } from 'svelte';
	import {
		createAppShellRuntime,
		createAppEventController,
		createAppShellController,
		createAppReplayCoordinator,
		createWarmingYearTracker,
		loadDatasetCatalog,
		type AppDatasetKey,
		type AppShellRuntime,
		type AppEventController,
		type AppShellController,
		type AppReplayCoordinator,
	} from '$lib/application/app';
	import type { ComputeReplayBoundary } from '$lib/compute/core';
	import type { AppRuntimeSession } from '$lib/application/runtime';
	import AppBabylonViewport from '$lib/components/app/AppBabylonViewport.svelte';
	import AppLaunchPanel from '$lib/components/app/AppLaunchPanel.svelte';
	import AppCityPreviewPanel from '$lib/components/app/AppCityPreviewPanel.svelte';
	import AppCountryTextureMixer from '$lib/components/app/AppCountryTextureMixer.svelte';
	import AppCurvesPanel from '$lib/components/app/AppCurvesPanel.svelte';
	import AppDatasetStatusCard from '$lib/components/app/AppDatasetStatusCard.svelte';
	import AppProjectionRail from '$lib/components/app/AppProjectionRail.svelte';
	import AppYearRail from '$lib/components/app/AppYearRail.svelte';
	import AppDatasetSummaryModal from '$lib/components/app/AppDatasetSummaryModal.svelte';
	import AppLoadingModal from '$lib/components/app/AppLoadingModal.svelte';
	import AppConesPanel from '$lib/components/app/AppConesPanel.svelte';
	import { draggablePanel } from '$lib/actions/draggable';
	import type { LoadingIssue, LoadingStep } from '$lib/components/app/loading';
	import type { DatasetLoadSummary } from '$lib/components/app/summary';
	import {
		ANGULAR_PRECISION_OPTIONS,
		APP_DEFAULT_PROJECTION_SETTINGS,
		coneSettings,
		countrySettings,
		type AngularPrecision,
		type AppProjectionMode,
		type ProjectionSettings,
	} from '$lib/application/app';
	import type { AppRuntimeProfile } from '$lib/application/runtime';
	import type { PreparedAppDataset } from '$lib/application/app/dataset-loader';

	interface AppDatasetOption {
		key: AppDatasetKey;
		label: string;
	}

	interface ProfileOption {
		key: AppRuntimeProfile;
		label: string;
	}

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
	let warmingYear = $state<number | null>(null);
	let projectionStart = $state<AppProjectionMode>('none');
	let projectionEnd = $state<AppProjectionMode>('none');
	let projectionPercent = $state(100);
	let projectionStartSettings = $state<ProjectionSettings>(APP_DEFAULT_PROJECTION_SETTINGS);
	let projectionEndSettings = $state<ProjectionSettings>(APP_DEFAULT_PROJECTION_SETTINGS);
	let selectedProfile = $state<AppRuntimeProfile>('webgl2');
	let countryMaterialOpacityPercent = $state(100);
	let countryExtrusionPercent = $state(5);
	let viewportReplayNonce = $state(0);
	let viewportReplayBoundary = $state<ComputeReplayBoundary | null>(null);
	let selectedDatasetKey = $state<AppDatasetKey>('');
	let datasetOptions = $state<AppDatasetOption[]>([]);
	let activePanel = $state<'launch' | 'status' | 'cities' | 'countries' | 'cones' | 'curves' | null>(null);
	let replayCoordinator: AppReplayCoordinator | null = null;
	let rawConesPending = $state(false);
	let appEvents: AppEventController | null = null;
	let shellController = $state<AppShellController | null>(null);
	const warmingYearTracker = createWarmingYearTracker((year) => {
		warmingYear = year;
	});
	const appTestHooks = {
		setLoadedDataset(dataset: PreparedAppDataset | null): void {
			loadedDataset = dataset;
			selectedDatasetKey = dataset?.appDatasetKey ?? '';
			selectedYear = dataset?.yearValues[0] ?? null;
		},
		setWarmingYear(year: number | null): void {
			warmingYear = year;
		},
	};
	const exposeTestHooks = import.meta.env.DEV || import.meta.env.MODE === 'test';

	function setRawConesPending(pending: boolean): void {
		rawConesPending = pending;
	}

	function togglePanel(panel: NonNullable<typeof activePanel>): void {
		activePanel = activePanel === panel ? null : panel;
	}

	function requestReplay(input: Parameters<AppReplayCoordinator['request']>[0]): void | Promise<void> {
		console.log('[SNIFFER] page.requestReplay START', input, 'replayCoordinator=', !!replayCoordinator);
		const request = replayCoordinator?.request(input);
		console.log('[SNIFFER] page.requestReplay coordinator.request returned');
		if (input.yearChanged) {
			const nextYear = selectedYear;
			if (nextYear !== null) {
				const requestId = warmingYearTracker.begin(nextYear);
				void Promise.resolve(request).finally(() => {
					console.log('[SNIFFER] page.requestReplay warming settled');
					warmingYearTracker.settle(requestId);
				});
			} else {
				warmingYearTracker.begin(null);
			}
		}
		return request;
	}

	onMount(() => {
		let mounted = true;
		shellRuntime = createAppShellRuntime();
		runtime = shellRuntime.runtime;
		replayCoordinator = createAppReplayCoordinator(runtime.computeSession, (boundary) => {
			console.log('[SNIFFER] page: replayBoundary callback, reason=', boundary.reason, 'stage=', boundary.stage);
			viewportReplayBoundary = boundary;
			viewportReplayNonce += 1;
			console.log('[SNIFFER] page: viewportReplayBoundary set, nonce=', viewportReplayNonce);
		});
		console.log('[SNIFFER] app.mount: testing setTimeout');
		setTimeout(() => {
			console.log('[SNIFFER] app.mount: setTimeout fired');
		}, 0);
		appEvents = createAppEventController({
			setSelectedDatasetKey: (datasetKey) => {
				selectedDatasetKey = datasetKey;
			},
			setSelectedProfile: (profile: AppRuntimeProfile) => {
				selectedProfile = profile;
			},
			setSelectedYear: (year) => {
				selectedYear = year;
			},
			setProjectionStart: (projection) => {
				projectionStart = projection;
			},
			setProjectionEnd: (projection) => {
				projectionEnd = projection;
			},
			setProjectionPercent: (percent) => {
				projectionPercent = percent;
			},
			setProjectionStartSettings: (settings) => {
				projectionStartSettings = settings;
			},
			setProjectionEndSettings: (settings) => {
				projectionEndSettings = settings;
			},
			setCountryMaterialOpacityPercent: (percent) => {
				countryMaterialOpacityPercent = percent;
			},
			setCountryExtrusionPercent: (percent) => {
				countryExtrusionPercent = percent;
			},
			setCountryInteriorPointSpacingDegrees: (degrees) => {
				countrySettings.update((settings) => ({
					...settings,
					interiorPointSpacingDegrees: degrees,
				}));
				requestReplay({ countryDensityChanged: true });
			},
			setConeAngularPrecision: (precision) => {
				const valid = (ANGULAR_PRECISION_OPTIONS as readonly number[]).includes(precision)
					? (precision as AngularPrecision)
					: 15;
				coneSettings.update((s) => ({ ...s, angularPrecision: valid }));
			},
			setConeNeighborLimit: (limit) => {
				coneSettings.update((s) => ({ ...s, neighborLimit: limit }));
			},
			setConeRestrictionMode: (mode) => {
				coneSettings.update((s) => ({ ...s, restrictionMode: mode }));
			},
			setConeVisible: (visible) => {
				coneSettings.update((s) => ({ ...s, visible }));
			},
			requestReplay,
		});
		(window as any).__appEvents = appEvents;
		if (exposeTestHooks) {
			(window as any).__appTestHooks = appTestHooks;
		}
		shellController = createAppShellController({
			getSelectedDatasetKey: () => selectedDatasetKey,
			setSelectedDatasetKey: (datasetKey) => {
				selectedDatasetKey = datasetKey;
			},
			getSelectedProfile: () => selectedProfile,
			setSelectedProfile: (profile: AppRuntimeProfile) => {
				selectedProfile = profile;
			},
			getSelectedYear: () => selectedYear,
			setSelectedYear: (year) => {
				selectedYear = year;
			},
			getProjectionStart: () => projectionStart,
			setProjectionStart: (projection) => {
				projectionStart = projection;
			},
			getProjectionEnd: () => projectionEnd,
			setProjectionEnd: (projection) => {
				projectionEnd = projection;
			},
			getProjectionPercent: () => projectionPercent,
			setProjectionPercent: (percent) => {
				projectionPercent = percent;
			},
			getProjectionStartSettings: () => projectionStartSettings,
			setProjectionStartSettings: (settings) => {
				projectionStartSettings = settings;
			},
			getProjectionEndSettings: () => projectionEndSettings,
			setProjectionEndSettings: (settings) => {
				projectionEndSettings = settings;
			},
			getCountryMaterialOpacityPercent: () => countryMaterialOpacityPercent,
			setCountryMaterialOpacityPercent: (percent) => {
				countryMaterialOpacityPercent = percent;
			},
			getCountryExtrusionPercent: () => countryExtrusionPercent,
			setCountryExtrusionPercent: (percent) => {
				countryExtrusionPercent = percent;
			},
			getRuntimeReady: () => runtimeReady,
			getLoading: () => loading,
			setLoading: (nextLoading) => {
				loading = nextLoading;
			},
			setLoadingSteps: (steps) => {
				loadingSteps = steps;
			},
			setLoadingIssues: (issues) => {
				loadingIssues = issues;
			},
			appendLoadingIssues: (issues) => {
				loadingIssues = [...loadingIssues, ...issues];
			},
			flushLoadingIssues: async () => {
				await tick();
			},
			setSummaryOpen: (open) => {
				summaryOpen = open;
			},
			setLoadedDataset: (dataset) => {
				loadedDataset = dataset;
			},
			setDatasetSummary: (summary) => {
				datasetSummary = summary;
			},
			requestReplay,
		});
		void loadDatasetCatalog(fetch)
			.then((catalog) => {
				if (!mounted) {
					return;
				}
				datasetOptions = catalog.map((name) => ({
					key: name,
					label: shellController?.formatDatasetLabel(name) ?? name,
				}));
				if (!datasetOptions.some((option) => option.key === selectedDatasetKey)) {
					selectedDatasetKey = datasetOptions[0]?.key ?? '';
				}
			})
			.catch((error) => {
				console.error('Dataset catalog load failed', error);
				if (mounted) {
					datasetOptions = [];
					selectedDatasetKey = '';
				}
			});
		void shellRuntime.runtimeReady.finally(() => {
			if (mounted) {
				runtimeReady = true;
			}
		});
		return () => {
			mounted = false;
			if (exposeTestHooks) {
				delete (window as any).__appTestHooks;
			}
			replayCoordinator?.dispose();
			replayCoordinator = null;
			appEvents = null;
			shellController = null;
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
	{#if rawConesPending && !loading}
		<div class="replay-overlay" aria-hidden="true" data-testid="raw-cones-pending-overlay">
			<div class="replay-card">Rebuilding the scene</div>
		</div>
	{/if}
		<AppBabylonViewport
			dataset={loadedDataset}
			countryGeometries={loadedDataset?.countryGeometries ?? null}
			countryGeojson={loadedDataset?.countryGeojson ?? null}
			countryMaterialOpacity={countryMaterialOpacityPercent / 100}
			countryExtrusionPercent={countryExtrusionPercent}
			activeYear={selectedYear}
			activeProjection={shellController?.formatProjectionSummary() ?? ''}
			activeProfile={selectedProfile}
			replayBoundary={viewportReplayBoundary}
			replayNonce={viewportReplayNonce}
			projectionStart={projectionStart}
			projectionEnd={projectionEnd}
			projectionPercent={projectionPercent}
			projectionStartSettings={projectionStartSettings}
			projectionEndSettings={projectionEndSettings}
		/>

		<AppYearRail
			yearOptions={loadedDataset?.yearValues ?? []}
			selectedYear={selectedYear}
			loading={loading}
			warmingYear={warmingYear}
				onYearChange={(year) => {
					appEvents?.setYear(year);
				}}
		/>

	<nav class="dock dock-left dock-secondary" aria-label="App commands">
		<button
			type="button"
			class="dock-button"
			title="Load dataset"
			aria-label="Load dataset"
			aria-pressed={activePanel === 'launch'}
			data-testid="launch-panel-toggle"
		onclick={() => togglePanel('launch')}
		>
			⬚
		</button>
		<button
			type="button"
			class="dock-button"
			title="Countries"
			aria-label="Countries"
			aria-pressed={activePanel === 'countries'}
		onclick={() => togglePanel('countries')}
		>
			◫
		</button>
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
		<button
			type="button"
			class="dock-button"
			title="Cones"
			aria-label="Cones"
			aria-pressed={activePanel === 'cones'}
		onclick={() => togglePanel('cones')}
		>
			△
		</button>
		<button
			type="button"
			class="dock-button"
			title="Curves"
			aria-label="Curves"
			aria-pressed={activePanel === 'curves'}
		onclick={() => togglePanel('curves')}
		>
			⌒
		</button>
	</nav>

	<AppProjectionRail
		projectionStart={projectionStart}
		projectionEnd={projectionEnd}
		projectionPercent={projectionPercent}
		projectionStartSettings={projectionStartSettings}
		projectionEndSettings={projectionEndSettings}
		onProjectionStartChange={(projection) => {
			appEvents?.setProjectionStart(projection);
		}}
		onProjectionEndChange={(projection) => {
			appEvents?.setProjectionEnd(projection);
		}}
		onProjectionPercentChange={(percent) => {
			appEvents?.setProjectionPercent(percent);
		}}
		onProjectionStartSettingsChange={(settings) => {
			appEvents?.setProjectionStartSettings(settings);
		}}
		onProjectionEndSettingsChange={(settings) => {
			appEvents?.setProjectionEndSettings(settings);
		}}
	/>

	{#if activePanel === 'launch'}
		<section class="panel panel-left" aria-label="Dataset launch" use:draggablePanel>
			<button class="panel-close" data-panel-close type="button" aria-label="Close launch panel" onclick={() => (activePanel = null)}>×</button>
			<div class="panel-head" data-drag-handle>
				<p>Launch</p>
			</div>
			<AppLaunchPanel
					datasetOptions={datasetOptions}
					profileOptions={PROFILE_OPTIONS}
					selectedDatasetKey={selectedDatasetKey}
					selectedProfile={selectedProfile}
					loading={loading}
					loadedDatasetKey={loadedDataset?.appDatasetKey ?? null}
					onDatasetSelect={(datasetKey) => {
						appEvents?.selectDataset(datasetKey);
					}}
					onProfileSelect={(profile) => {
						appEvents?.selectProfile(profile);
					}}
					onLaunch={() => shellController?.loadSelectedDataset()}
				/>
		</section>
	{/if}

	{#if activePanel === 'status'}
		<section class="panel panel-left" aria-label="Dataset status" use:draggablePanel>
			<button class="panel-close" data-panel-close type="button" aria-label="Close dataset status" onclick={() => (activePanel = null)}>×</button>
			<div class="panel-head" data-drag-handle>
				<p>Status</p>
			</div>
			<AppDatasetStatusCard
				summary={datasetSummary}
				onShowDetails={() => {
					summaryOpen = true;
				}}
				onReload={() => shellController?.loadSelectedDataset()}
			/>
		</section>
	{/if}

	{#if activePanel === 'cities'}
		<section class="panel panel-right" aria-label="Prepared cities" use:draggablePanel>
			<button class="panel-close" data-panel-close type="button" aria-label="Close city preview" onclick={() => (activePanel = null)}>×</button>
			<div class="panel-head" data-drag-handle>
				<p>Cities</p>
			</div>
			<AppCityPreviewPanel dataset={loadedDataset} />
		</section>
	{/if}

	{#if activePanel === 'countries'}
		<section class="panel panel-right" aria-label="Country controls" use:draggablePanel>
			<button class="panel-close" data-panel-close type="button" aria-label="Close country controls" onclick={() => (activePanel = null)}>×</button>
				<AppCountryTextureMixer
					opacityPercent={countryMaterialOpacityPercent}
					extrusionPercent={countryExtrusionPercent}
					onOpacityPercentChange={(value) => {
						appEvents?.setCountryMaterialOpacityPercent(value);
					}}
					onExtrusionPercentChange={(value) => {
						appEvents?.setCountryExtrusionPercent(value);
					}}
				/>
		</section>
	{/if}

	{#if activePanel === 'cones'}
		<section class="panel panel-right" aria-label="Cone controls" use:draggablePanel>
			<button class="panel-close" data-panel-close type="button" aria-label="Close cone controls" onclick={() => (activePanel = null)}>×</button>
			<AppConesPanel />
		</section>
	{/if}

	{#if activePanel === 'curves'}
		<section class="panel panel-right" aria-label="Curve controls" use:draggablePanel>
			<button class="panel-close" data-panel-close type="button" aria-label="Close curve controls" onclick={() => (activePanel = null)}>×</button>
			<AppCurvesPanel />
		</section>
	{/if}

	<AppLoadingModal
		open={loading}
		title="Loading dataset"
		steps={loadingSteps}
		issues={loadingIssues}
		issueGroups={shellController?.groupLoadingIssues(loadingIssues) ?? []}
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

	.panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.25rem 0.4rem 0.5rem;
		color: #e5efef;
		cursor: grab;
		user-select: none;
		touch-action: none;
	}

	.panel-head p {
		margin: 0;
		font-size: 0.68rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #88d6d2;
	}

	.panel-left {
		left: 1rem;
		top: 4rem;
	}

	.panel-right {
		right: 1rem;
		top: 4rem;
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

	.replay-overlay {
		position: fixed;
		inset: 0;
		z-index: 19;
		display: grid;
		place-items: center;
		background: rgba(4, 10, 13, 0.16);
		backdrop-filter: blur(14px) saturate(0.8);
		pointer-events: all;
	}

	.replay-card {
		padding: 0.8rem 1rem;
		border-radius: 999px;
		background: rgba(7, 14, 18, 0.72);
		border: 1px solid rgba(136, 214, 210, 0.18);
		color: #eaf7f7;
		font-size: 0.85rem;
		letter-spacing: 0.02em;
	}
</style>
