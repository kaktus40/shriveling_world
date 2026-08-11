<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { runPhase2Engine } from '$lib/benchmarks/phase2-engine';
	
	let status = 'Initializing...';
	let progress = 0;

	// Récupérer le mode ('parity' ou 'performance') depuis l'URL
	$: mode = $page.params.mode;

	async function loadDatasetFiles() {
		const files = [
			'cities.csv',
			'transport_network.csv',
			'population.csv',
			'countries.geojson',
			'transport_modes.csv',
			'transport_mode_speed.csv'
		];
		
		// Dataset spécifique au mode pour éviter les conflits
		const modePrefix = mode === 'performance' ? 'perf-' : '';
		
		return Promise.all(
			files.map(async (name) => {
				const response = await fetch(`/benchmark/synthetic-dataset/${modePrefix}${name}`);
				if (!response.ok) {
					throw new Error(`Failed to load ${name}: ${response.status} ${response.statusText}`);
				}
				return { name, text: await response.text() };
			})
		);
	}

	onMount(async () => {
		try {
			if (mode !== 'parity' && mode !== 'performance') {
				throw new Error(`Invalid benchmark mode: ${mode}`);
			}

			status = 'Loading dataset...';
			const syntheticFiles = await loadDatasetFiles();
			
			status = `Running Benchmark [${mode.toUpperCase()}]...`;
			
			// Configuration par défaut (Parity)
			let args = {
				benchmarkMode: mode,
				syntheticFiles,
				years: [2000, 2004],
				coneLengths: [2_000_000, 4_000_000, 7_000_000],
				restrictionModes: ['raw', 'country-only', 'cones-only', 'country-and-cones'],
				algorithmNames: ['bidirectional', 'exhaustive'],
				stabilityLimits: [32, 50, 180],
				azimuthSampleCount: 360,
				sectorCount: 36,
				neighborLimit: 100,
				attenuationRadians: Math.PI / 12,
				generatedAtIso: new Date().toISOString(),
				debugCityLimit: 20,
				debugMaxRuns: 0,
				debugWebgpuFailures: false,
				debugWebgpuOnly: false,
				debugWebgpuTiming: false,
			};

			// Surcharges si mode Performance
			if (mode === 'performance') {
				args.years = [2000, 2004, 2008];
				args.restrictionModes = ['country-and-cones'];
				args.algorithmNames = ['bidirectional'];
				args.stabilityLimits = [180];
				args.debugCityLimit = 0; // Pas de limite debug en performance
			}
			
			const report = await runPhase2Engine(args);
			
			status = `Benchmark [${mode.toUpperCase()}] Complete.`;
			progress = 100;
			
			// Auto-download report as JSON
			const json = JSON.stringify(report, null, 2);
			const blob = new Blob([json], { type: 'application/json' });
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = `benchmark-${mode}-${Date.now()}.json`;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			URL.revokeObjectURL(url);
		} catch (e) {
			console.error(e);
			status = `Error: ${e}`;
			(window as any).__benchmarkReport = { status: 'error', error: String(e) };
		}
	});
</script>

<main>
	<h1>Benchmark Progress - {mode?.toUpperCase()}</h1>
	<p>Status: {status}</p>
	<progress value={progress} max="100"></progress>
</main>
