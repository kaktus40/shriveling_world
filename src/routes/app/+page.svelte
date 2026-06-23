<script lang="ts">
	import { tick, onMount } from 'svelte';
	import {
		createAppShellRuntime,
		createReducedAppDataset,
		type AppShellRuntime,
	} from '$lib/application/app';
	import type { AppRuntimeSession } from '$lib/application/runtime';
	import { ingestDataset, prepareDataset, type PreparedDataset } from '$lib/domain/data';
	import AppLandingState from '$lib/components/app/AppLandingState.svelte';
	import AppLoadingModal from '$lib/components/app/AppLoadingModal.svelte';
	import type { LoadingStep } from '$lib/components/app/loading';

	let shellRuntime: AppShellRuntime | null = null;
	let runtime: AppRuntimeSession | null = null;
	let runtimeReady = false;
	let loading = false;
	let loadedDataset: PreparedDataset | null = null;
	let loadingSteps: LoadingStep[] = [];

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
		loadedDataset = null;

		setLoadingSteps(0);
		await tick();

		const source = createReducedAppDataset();

		setLoadingSteps(1);
		await tick();
		const ingested = ingestDataset(source);

		setLoadingSteps(2);
		await tick();
		loadedDataset = prepareDataset(ingested);

		setLoadingSteps(3);
		await tick();
		loading = false;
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
		<button class="load-button" type="button" on:click={loadReducedDataset} disabled={loading}>
			{loading ? 'Loading dataset...' : loadedDataset ? 'Reload reduced dataset' : 'Load reduced dataset'}
		</button>
	</div>

	<AppLandingState
		runtimeReady={runtimeReady}
		dirtyTickThreshold={runtime?.computeSession.dirtyTickThreshold ?? 0}
		datasetKey={loadedDataset?.datasetKey ?? null}
	/>

	<AppLoadingModal open={loading} title="Loading reduced dataset" steps={loadingSteps} />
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
