<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { runPhase2Engine } from '$lib/benchmarks/phase2-engine';
	
	let status = 'Initializing...';
	let report: any = null;
	let durationTable: any = { rows: [], profiles: [] };
	let parityTable: any = { rows: [] };

	$: mode = $page.params.mode;

	function processReport(r: any) {
		const stages = ['pipelinePrepareMs', 'alphaPrecomputeMs', 'fusedConesMs', 'finalConesMs', 'totalMs'];
		const profiles = ['webgl2', 'webgpu', 'cpu'];
		
		durationTable = {
			profiles,
			rows: stages.map(stage => ({
				stage,
				data: profiles.map(profile => {
					if (profile === 'cpu') {
						const entry = r.durationSummary.find((s: any) => s.stage === stage && s.profile === profile);
						if (entry) return entry.meanMs.toFixed(1);
						if (stage !== 'totalMs') return '-';
						const cpuRuns = r.runs.filter((run: any) => run.cpuOracleMs > 0);
						return cpuRuns.length > 0 ? (cpuRuns.reduce((acc: any, run: any) => acc + run.cpuOracleMs, 0) / cpuRuns.length).toFixed(1) : '-';
					}
					const entry = r.durationSummary.find((s: any) => s.stage === stage && s.profile === profile);
					return entry ? entry.meanMs.toFixed(1) : '-';
				})
			}))
		};

		parityTable = {
			rows: r.comparisonSummary
				.filter((c: any) => c.kind === 'cpu')
				.map((c: any) => ({
					profile: c.otherProfile.toUpperCase(),
					stage: c.stage,
					maxAbs: c.maxAbs.toExponential(2),
					mismatches: c.sampleCount > 0 ? ((c.mismatchCount / c.sampleCount) * 100).toFixed(2) + '%' : '0%'
				}))
		};
	}

	async function loadDatasetFiles() {
		const files = ['cities.csv', 'transport_network.csv', 'population.csv', 'countries.geojson', 'transport_modes.csv', 'transport_mode_speed.csv'];
		const modePrefix = mode === 'performance' ? 'perf-' : '';
		return Promise.all(files.map(async (name) => {
			const response = await fetch(`/synthetic-dataset/${modePrefix}${name}`);
			return { name, text: await response.text() };
		}));
	}

	onMount(async () => {
		let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
		let supervisorWs: WebSocket | null = null;
		try {
			if (mode !== 'parity' && mode !== 'performance') throw new Error(`Invalid benchmark mode: ${mode}`);
			status = 'Loading dataset...';
			const syntheticFiles = await loadDatasetFiles();
			status = `Running Benchmark [${mode.toUpperCase()}]...`;
			
			let args = {
				benchmarkMode: mode, syntheticFiles,
				years: mode === 'performance' ? [2000, 2004, 2008] : [2000, 2004],
				coneLengths: mode === 'performance' ? [2_000_000, 4_000_000, 7_000_000] : [2_000_000, 7_000_000],
				restrictionModes: mode === 'performance' ? ['country-and-cones'] : ['raw', 'country-only', 'cones-only', 'country-and-cones'],
				algorithmNames: mode === 'performance' ? ['bidirectional'] : ['bidirectional', 'exhaustive'],
				stabilityLimits: mode === 'performance' ? [180] : [32, 180],
				azimuthSampleCount: 360, sectorCount: 36, neighborLimit: 100, attenuationRadians: Math.PI / 12,
				generatedAtIso: new Date().toISOString(), debugCityLimit: mode === 'performance' ? 0 : 20,
				debugMaxRuns: 0, debugWebgpuFailures: false, debugWebgpuOnly: false, debugWebgpuTiming: false,
			};
			
			const wsPort = $page.url.searchParams.get('wsPort');
			if (wsPort) {
				try {
					supervisorWs = new WebSocket(`ws://${location.hostname}:${wsPort}/benchmark?mode=${mode}`);
				} catch (e) {
					console.warn('Canal de supervision WebSocket indisponible:', e);
				}
			}
			
			let runsCompleted = 0;
			let lastProfile: string | null = null;
			let lastAlgorithm: string | null = null;
			const sendHeartbeat = () => {
				fetch('/api/benchmark/heartbeat', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						benchmarkMode: mode,
						runsCompleted,
						profile: lastProfile,
						algorithm: lastAlgorithm
					})
				}).catch(() => {});
				if (supervisorWs && supervisorWs.readyState === WebSocket.OPEN) {
					supervisorWs.send(JSON.stringify({
						benchmarkMode: mode,
						runsCompleted,
						profile: lastProfile,
						algorithm: lastAlgorithm
					}));
				}
			};
			const onProgress = (run: any) => {
				runsCompleted += 1;
				lastProfile = run.profile;
				lastAlgorithm = run.algorithm;
				document.title = `Benchmark [${mode.toUpperCase()}] — ${runsCompleted} runs`;
				sendHeartbeat();
			};
			heartbeatInterval = setInterval(sendHeartbeat, 15000);

			report = await runPhase2Engine(args, onProgress);
			processReport(report);
			
			status = `Benchmark [${mode.toUpperCase()}] Complete. Saving report...`;
			console.log('Sending report to API...');
			
			const response = await fetch('/api/benchmark/save', { 
				method: 'POST', 
				headers: {'Content-Type': 'application/json'}, 
				body: JSON.stringify(report) 
			});

			if (response.ok) {
				const result = await response.json();
				status = `Report saved: ${result.savedAt}`;
			} else {
				status = `Failed to save report: ${response.statusText}`;
			}
		} catch (e) {
			console.error(e);
			status = `Error: ${e}`;
		} finally {
			if (heartbeatInterval) clearInterval(heartbeatInterval);
			if (supervisorWs && supervisorWs.readyState === WebSocket.OPEN) supervisorWs.close();
		}
	});
</script>

<main style="padding: 20px; font-family: sans-serif;">
	<h1>Benchmark: {mode?.toUpperCase()}</h1>
	<p>Status: {status}</p>
	
	{#if report}
		<h2>Synthèse des Durées (Mean Ms)</h2>
		<table border="1" style="border-collapse: collapse; width: 60%; text-align: right;">
			<thead><tr><th>Étape</th>{#each durationTable.profiles as p}<th>{p.toUpperCase()}</th>{/each}</tr></thead>
			<tbody>
				{#each durationTable.rows as row}
					<tr><th style="text-align: left; padding: 4px;">{row.stage}</th>{#each row.data as val}<td style="padding: 4px;">{val}</td>{/each}</tr>
				{/each}
			</tbody>
		</table>

        {#if mode === 'parity'}
            <h2>Parité vs CPU Oracle (Divergences)</h2>
            <table border="1" style="border-collapse: collapse; width: 60%; text-align: right;">
                <thead><tr><th>Profil</th><th>Étape</th><th>MaxAbs</th><th>Mismatch %</th></tr></thead>
                <tbody>
                    {#each parityTable.rows as row}
                        <tr>
                            <td style="padding: 4px;">{row.profile}</td>
                            <td style="padding: 4px;">{row.stage}</td>
                            <td style="padding: 4px;">{row.maxAbs}</td>
                            <td style="padding: 4px;">{row.mismatches}</td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        {/if}
	{/if}
</main>
