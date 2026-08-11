<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { runPhase2Engine } from '$lib/benchmarks/phase2-engine';
	
	let status = 'Initializing...';
	let report: any = null;
	$: mode = $page.params.mode;

	async function loadDatasetFiles() {
		const files = ['cities.csv', 'transport_network.csv', 'population.csv', 'countries.geojson', 'transport_modes.csv', 'transport_mode_speed.csv'];
		const modePrefix = mode === 'performance' ? 'perf-' : '';
		return Promise.all(files.map(async (name) => {
			const response = await fetch(`/benchmark/synthetic-dataset/${modePrefix}${name}`);
			return { name, text: await response.text() };
		}));
	}

	onMount(async () => {
		try {
			status = 'Loading dataset...';
			const syntheticFiles = await loadDatasetFiles();
			status = `Running Benchmark [${mode.toUpperCase()}]...`;
			
			const args = {
				benchmarkMode: mode, syntheticFiles,
				years: mode === 'performance' ? [2000, 2004, 2008] : [2000, 2004],
				coneLengths: [2_000_000, 4_000_000, 7_000_000],
				restrictionModes: mode === 'performance' ? ['country-and-cones'] : ['raw', 'country-only', 'cones-only', 'country-and-cones'],
				algorithmNames: mode === 'performance' ? ['bidirectional'] : ['bidirectional', 'exhaustive'],
				stabilityLimits: mode === 'performance' ? [180] : [32, 50, 180],
				azimuthSampleCount: 360, sectorCount: 36, neighborLimit: 100, attenuationRadians: Math.PI / 12,
				generatedAtIso: new Date().toISOString(), debugCityLimit: mode === 'performance' ? 0 : 20,
				debugMaxRuns: 0, debugWebgpuFailures: false, debugWebgpuOnly: false, debugWebgpuTiming: false,
			};
			
			report = await runPhase2Engine(args);
			status = 'Benchmark Complete.';
			
			await fetch('/api/benchmark/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) });
		} catch (e) {
			console.error(e);
			status = `Error: ${e}`;
		}
	});
</script>

<main style="padding: 20px; font-family: monospace;">
	<h1>Benchmark: {mode?.toUpperCase()}</h1>
	<p>Status: {status}</p>
	{#if report}
		<h2>Résultats</h2>
		<pre>{JSON.stringify(report.durationSummary, null, 2)}</pre>
        {#if report.comparisons}
            <h2>Comparaisons vs Oracle</h2>
            <pre>{JSON.stringify(report.comparisonSummary.filter((c:any) => c.kind === 'cpu'), null, 2)}</pre>
        {/if}
	{/if}
</main>
