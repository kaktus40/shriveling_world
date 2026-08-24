<script lang="ts">
	/**
	 * Page debug shrivelingCore.
	 *
	 * Exerce le PipelineHost de bout en bout : chargement dataset (5000 villes),
	 * bascule webgpu/webgl2, changement d'année et de projection, avec les
	 * chronos par étape (onStep) affichés en direct.
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { Scene } from '@babylonjs/core/scene';
	import { createBabylonEngine } from '$lib/compute/backends/engine-factory';
	import { createPipelineCore } from '$lib/shrivelingCore';
	import { APP_PROJECTION_MODES, type AppProjectionMode } from '$lib/application/app/projection';

	let canvas: HTMLCanvasElement;
	let hostEl: HTMLDivElement;

	type Core = ReturnType<typeof createPipelineCore>;
	let core: Core | null = null;
	let booted = false;
	let loading = false;
	let statusMessage = 'Idle — charge un dataset pour démarrer.';
	let errorMessage = '';

	let datasetCityCount = 0;
	let yearSpan: readonly number[] = [];
	let activeYear: number | null = null;
	let currentProfile: 'webgl2' | 'webgpu' = 'webgpu';

	let projectionStart: AppProjectionMode = 'none';
	let projectionEnd: AppProjectionMode = 'equirectangular';
	let projectionPercent = 100;

	interface StepRow {
		index: number;
		step: string;
		ms: number;
		error?: string;
	}
	let stepRows: StepRow[] = [];
	let stepCounter = 0;

	const SYNTHETIC_FILES = [
		'cities.csv',
		'transport_network.csv',
		'population.csv',
		'countries.geojson',
		'transport_modes.csv',
		'transport_mode_speed.csv',
	];

	async function fetchDatasetBuffers(cityCount: 500 | 5000): Promise<{ csvFiles: ArrayBuffer[]; geojson: ArrayBuffer }> {
		const prefix = cityCount === 5000 ? 'perf-' : ''; // No prefix for 500 (files are just cities.csv, etc.)
		const buffers: ArrayBuffer[] = [];
		let geojson = new ArrayBuffer(0);
		for (const name of SYNTHETIC_FILES) {
			const response = await fetch(`/synthetic-dataset/${prefix}${name}`);
			if (!response.ok) throw new Error(`Fichier manquant: ${prefix}${name} (${response.status})`);
			const buffer = await response.arrayBuffer();
			if (name.endsWith('.geojson')) geojson = buffer;
			else buffers.push(buffer);
		}
		return { csvFiles: buffers, geojson };
	}

	function recordStep(step: string, ms: number, meta?: Record<string, unknown>): void {
		stepCounter += 1;
		const error = meta && typeof meta.error === 'string' ? meta.error.slice(0, 160) : undefined;
		stepRows = [{ index: stepCounter, step, ms: Math.round(ms * 100) / 100, error }, ...stepRows].slice(0, 40);
	}

	async function boot(profile: 'webgl2' | 'webgpu'): Promise<void> {
		const handle = await createBabylonEngine(profile, canvas);
		const scene = new Scene(handle.engine);
		core = createPipelineCore({
			engine: handle.engine,
			scene,
			host: hostEl,
			profile,
			onStep: (stepName, durationMs, meta) => recordStep(stepName, durationMs, meta),
		});
		currentProfile = profile;
	}

	async function loadDataset(cityCount: 500 | 5000): Promise<void> {
		if (!core || loading) return;
		loading = true;
		errorMessage = '';
		statusMessage = `Chargement dataset ${cityCount} villes (${currentProfile})…`;
		try {
			const { csvFiles, geojson } = await fetchDatasetBuffers(cityCount);
			await core.loadData({ csvFiles, geojson });
			datasetCityCount = core.dataset?.cityCount ?? 0;
			yearSpan = core.dataset?.yearSpan ?? [];
			activeYear = yearSpan[0] ?? null;
			statusMessage = `Dataset prêt — ${datasetCityCount} villes, ${yearSpan.length} années (profil ${currentProfile}).`;
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : String(error);
			statusMessage = 'Échec du chargement.';
		} finally {
			loading = false;
		}
	}

	async function switchProfile(profile: 'webgl2' | 'webgpu'): Promise<void> {
		if (!core || !booted) return;
		statusMessage = `Bascule profil → ${profile}…`;
		try {
			await core.selectProfile(profile);
			currentProfile = core.profile;
			statusMessage = `Profil actif: ${currentProfile}. Dataset conservé — teste année/projection.`;
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : String(error);
		}
	}

	function applyYear(year: number): void {
		if (!core) return;
		core.setYear(year);
		activeYear = year;
	}

	function applyProjection(): void {
		if (!core) return;
		core.setProjectionStart(projectionStart);
		core.setProjectionEnd(projectionEnd);
		core.setProjectionPercent(projectionPercent);
	}

	onMount(async () => {
		// ?profile=webgl2 permet de démarrer directement sur webgl2 (utile en environnement
		// sans adaptateur WebGPU, ex. Chromium headless SwiftShader).
		const requested = $page.url.searchParams.get('profile') === 'webgl2' ? 'webgl2' : 'webgpu';
		try {
			await boot(requested);
			booted = true;
			statusMessage = `Core initialisé (${requested}). Charge un dataset.`;
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : String(error);
			const fallback = requested === 'webgpu' ? 'webgl2' : 'webgpu';
			try {
				await boot(fallback);
				booted = true;
				statusMessage = `${requested} indisponible — core initialisé en ${fallback}. Charge un dataset.`;
			} catch (error2) {
				errorMessage += ' / ' + (error2 instanceof Error ? error2.message : String(error2));
				statusMessage = 'Aucun moteur GPU disponible.';
			}
		}
	});
</script>

<svelte:head>
	<title>Debug — shrivelingCore</title>
</svelte:head>

<div class="debug-shell">
	<header>
		<h1>Debug shrivelingCore</h1>
		<p class="status">{statusMessage}</p>
		{#if errorMessage}<p class="error">{errorMessage}</p>{/if}
	</header>

	<aside class="panel">
		<section>
			<h2>1 · Dataset</h2>
			<button disabled={!booted || loading} on:click={() => loadDataset(500)}>Charger 500 villes</button>
			<button disabled={!booted || loading} on:click={() => loadDataset(5000)}>Charger 5000 villes</button>
		</section>

		<section>
			<h2>2 · Profil</h2>
			<button
				class:active={currentProfile === 'webgpu'}
				disabled={!core}
				on:click={() => switchProfile('webgpu')}>WebGPU</button>
			<button
				class:active={currentProfile === 'webgl2'}
				disabled={!core}
				on:click={() => switchProfile('webgl2')}>WebGL2</button>
		</section>

		<section>
			<h2>3 · Année</h2>
			{#if yearSpan.length === 0}
				<p class="hint">Charge un dataset.</p>
			{:else}
				<div class="years">
					{#each yearSpan as year (year)}
						<button class:active={activeYear === year} on:click={() => applyYear(year)}>{year}</button>
					{/each}
				</div>
			{/if}
		</section>

		<section>
			<h2>4 · Projection</h2>
			<label>
				Départ
				<select bind:value={projectionStart} on:change={applyProjection}>
					{#each APP_PROJECTION_MODES as mode}<option value={mode}>{mode}</option>{/each}
				</select>
			</label>
			<label>
				Arrivée
				<select bind:value={projectionEnd} on:change={applyProjection}>
					{#each APP_PROJECTION_MODES as mode}<option value={mode}>{mode}</option>{/each}
				</select>
			</label>
			<label>
				Percent {projectionPercent}%
				<input
					type="range"
					min="0"
					max="100"
					bind:value={projectionPercent}
					on:input={applyProjection}
				/>
			</label>
		</section>

		<section>
			<h2>Chronos onStep</h2>
			<div class="steps">
				{#each stepRows as row (row.index)}
					<div class="step-row">
						<span class="step-name">{row.step}</span><span class="step-ms">{row.ms} ms</span>
					</div>
					{#if row.error}<div class="step-error">↳ {row.error}</div>{/if}
				{:else}
					<p class="hint">Aucune étape.</p>
				{/each}
			</div>
		</section>
	</aside>

	<main class="viewport" bind:this={hostEl}>
		<canvas bind:this={canvas}></canvas>
	</main>
</div>

<style>
	.debug-shell {
		display: grid;
		grid-template-columns: 340px 1fr;
		grid-template-rows: auto 1fr;
		gap: 8px;
		height: 100vh;
		padding: 8px;
		box-sizing: border-box;
		font-family: system-ui, sans-serif;
		color: #dfe6ee;
		background: #0b1017;
	}
	header {
		grid-column: 1 / 3;
	}
	h1 { font-size: 1.1rem; margin: 0 0 4px; }
	.status { margin: 0; font-size: 0.85rem; color: #9fb3c8; }
	.error { margin: 4px 0 0; font-size: 0.85rem; color: #ff6b6b; }
	.panel {
		overflow-y: auto;
		background: #111927;
		border: 1px solid #1f2c3d;
		border-radius: 8px;
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.panel h2 { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.06em; color: #7f95ad; margin: 0 0 6px; }
	button {
		background: #182536;
		color: inherit;
		border: 1px solid #27394f;
		border-radius: 6px;
		padding: 6px 10px;
		margin: 0 4px 4px 0;
		cursor: pointer;
		font-size: 0.85rem;
	}
	button:hover:not(:disabled) { background: #20304a; }
	button.active { border-color: #4da3ff; color: #4da3ff; }
	button:disabled { opacity: 0.45; cursor: not-allowed; }
	.years { display: flex; flex-wrap: wrap; gap: 4px; }
	.years button { margin: 0; }
	label { display: block; font-size: 0.8rem; margin-bottom: 8px; color: #9fb3c8; }
	select, input[type='range'] { width: 100%; margin-top: 2px; }
	select { background: #182536; color: inherit; border: 1px solid #27394f; border-radius: 6px; padding: 4px; }
	.steps { max-height: 260px; overflow-y: auto; font-size: 0.78rem; }
	.step-row { display: flex; justify-content: space-between; padding: 2px 0; border-bottom: 1px solid #16202e; }
	.step-error { color: #ff8787; font-size: 0.72rem; padding: 0 0 4px 10px; white-space: pre-wrap; }
	.step-ms { color: #63d68d; font-variant-numeric: tabular-nums; }
	.hint { color: #5d718a; font-size: 0.8rem; }
	.viewport {
		position: relative;
		background: #05080c;
		border: 1px solid #1f2c3d;
		border-radius: 8px;
		overflow: hidden;
	}
	.viewport canvas { width: 100%; height: 100%; display: block; outline: none; }
</style>
