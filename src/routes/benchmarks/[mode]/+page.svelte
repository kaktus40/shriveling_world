<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { runPhase2Engine } from '$lib/benchmarks/phase2-engine';
	
	let status = 'Initializing...';
	let report: any = null;
	let durationTable: any = { rows: [], profiles: [] };
	let parityTable: any = { rows: [] };
	let staticTownParity: any[] = [];
	let gpuAlphaChain: any = null;
	let progress = { completed: 0, total: 0, percent: 0 };
	let currentRun: any = null;

	$: mode = $page.params.mode;

	function processReport(r: any) {
		const stages = ['pipelinePrepareMs', 'curvesMs', 'gpuAlphaChainBuildMs', 'fusedConesMs', 'finalConesMs', 'totalMs'];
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
					meanAbs: c.meanAbs?.toExponential(2) ?? '-',
					stdDevAbs: c.stdDevAbs?.toExponential(2) ?? '-',
					mismatches: c.comparedSamples > 0 ? ((c.mismatchCount / c.comparedSamples) * 100).toFixed(2) + '%' : '0%',
					samples: `${c.mismatchCount}/${c.comparedSamples}`
				}))
		};

		staticTownParity = r.staticTownParity ?? [];
		gpuAlphaChain = r.gpuAlphaChainParity ?? null;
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
			if (typeof localStorage !== 'undefined') localStorage.setItem('DEBUG_STATIC_TOWN', '1');
			if (mode !== 'parity' && mode !== 'performance') throw new Error(`Invalid benchmark mode: ${mode}`);
			status = 'Loading dataset...';
			const syntheticFiles = await loadDatasetFiles();
			status = `Running Benchmark [${mode.toUpperCase()}]...`;
			
			let args = {
				benchmarkMode: mode, syntheticFiles,
				years: mode === 'performance' ? [2000, 2004, 2008] : [2000, 2004],
				coneLengths: [3_000_000],
				restrictionModes: mode === 'performance' ? ['country-and-cones'] : ['raw', 'country-only', 'cones-only', 'country-and-cones'],
				algorithmNames: ['exhaustive'],
				stabilityLimits: [],
				azimuthSampleCount: 360, sectorCount: 36, neighborLimit: 100, attenuationRadians: Math.PI / 12,
				generatedAtIso: new Date().toISOString(), debugCityLimit: mode === 'performance' ? 0 : 20,
				debugMaxRuns: 0, debugWebgpuFailures: false, debugWebgpuOnly: false, debugWebgl2Only: false, debugWebgpuTiming: false,
				benchmarkProfiles: (() => { const p = $page.url.searchParams.get('profile'); return p === 'webgl2' || p === 'webgpu' ? [p] : null; })(),
			};
			
			const wsPort = $page.url.searchParams.get('wsPort');
			if (wsPort) {
				try {
					supervisorWs = new WebSocket(`ws://${location.hostname}:${wsPort}/benchmark?mode=${mode}`);
					const forward = (level: string) => (...parts: unknown[]) => {
						const line = parts.map((p) => (p instanceof Error ? `${p.message}\n${p.stack ?? ''}` : typeof p === 'string' ? p : JSON.stringify(p))).join(' ');
						if (supervisorWs && supervisorWs.readyState === WebSocket.OPEN) supervisorWs.send(JSON.stringify({ type: 'console', level, message: line.slice(0, 4000) }));
						const orig = level === 'error' ? (console as any)._origError : (console as any)._origWarn;
						orig(line);
					};
					(console as any)._origWarn ??= console.warn.bind(console);
					(console as any)._origError ??= console.error.bind(console);
					console.warn = forward('warn');
					console.error = forward('error');
				} catch (e) {
					console.warn('Canal de supervision WebSocket indisponible:', e);
				}
			}
			
			let runsCompleted = 0;
			let lastProfile: string | null = null;
			let lastAlgorithm: string | null = null;
			const sendHeartbeat = () => {
				const payload = {
					benchmarkMode: mode,
					runsCompleted,
					totalRuns: progress.total,
					percent: progress.percent,
					profile: lastProfile,
					algorithm: lastAlgorithm
				};
				fetch('/api/benchmark/heartbeat', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(payload)
				}).catch(() => {});
				if (supervisorWs && supervisorWs.readyState === WebSocket.OPEN) {
					supervisorWs.send(JSON.stringify(payload));
				}
			};
			const onProgress = (run: any, p: { completedRuns: number; totalRuns: number } | undefined) => {
				runsCompleted += 1;
				lastProfile = run.profile;
				lastAlgorithm = run.algorithm;
				currentRun = run;
				if (p) {
					progress = { completed: p.completedRuns, total: p.totalRuns, percent: Math.round((p.completedRuns / Math.max(1, p.totalRuns)) * 100) };
				}
				document.title = `Benchmark [${mode.toUpperCase()}] — ${runsCompleted}/${progress.total} runs`;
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

	{#if !report && progress.total > 0}
		<div style="margin: 16px 0; max-width: 600px;">
			<div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
				<span>Progression : {progress.completed} / {progress.total} passes ({progress.percent}%)</span>
				<span>{progress.percent}%</span>
			</div>
			<div style="background: #e0e0e0; border-radius: 4px; height: 18px; overflow: hidden;">
				<div style="background: #2f6f4f; height: 100%; width: {progress.percent}%; transition: width 0.3s;"></div>
			</div>
			{#if currentRun}
				<p style="font-size: 0.85em; color: #555; margin-top: 6px;">
					Pass en cours : profil <b>{currentRun.profile.toUpperCase()}</b> · algorithme <b>{currentRun.algorithm}</b> · restriction <b>{currentRun.restrictionMode}</b> · année <b>{currentRun.year}</b> · cône <b>{(currentRun.coneLengthMeters / 1e6).toFixed(0)}M</b>
				</p>
			{/if}
		</div>
	{/if}
	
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
            <h2>Parité vs CPU Oracle (Divergences, tolérance 1m)</h2>
            <table border="1" style="border-collapse: collapse; width: 85%; text-align: right;">
                <thead><tr><th>Profil</th><th>Étape</th><th>MaxAbs</th><th>MeanAbs</th><th>StdDev</th><th>Mismatch %</th><th>Échantillons</th></tr></thead>
                <tbody>
                    {#each parityTable.rows as row}
                        <tr>
                            <td style="padding: 4px;">{row.profile}</td>
                            <td style="padding: 4px;">{row.stage}</td>
                            <td style="padding: 4px;">{row.maxAbs}</td>
                            <td style="padding: 4px;">{row.meanAbs}</td>
                            <td style="padding: 4px;">{row.stdDevAbs}</td>
                            <td style="padding: 4px;">{row.mismatches}</td>
                            <td style="padding: 4px;">{row.samples}</td>
                        </tr>
                    {/each}
                </tbody>
            </table>

            {#if staticTownParity.length > 0}
                <h2>Parité Static-Town (Sélection GPU WebGPU vs Oracle CPU)</h2>
                <table border="1" style="border-collapse: collapse; width: 80%; text-align: right;">
                    <thead>
                        <tr>
                            <th>Profil</th>
                            <th>coneLength GPU (m)</th>
                            <th>coneLength CPU (m)</th>
                            <th>Δ coneLength (m)</th>
                            <th>Counts mismatch %</th>
                            <th>Counts maxAbs</th>
                            <th>Candidats mismatch %</th>
                            <th>Slots comparés</th>
                        </tr>
                    </thead>
                    <tbody>
                        {#each staticTownParity as p}
                            <tr>
                                <td style="padding: 4px;">{p.profile}</td>
                                <td style="padding: 4px;">{p.coneLengthGpuMeters?.toFixed(1)}</td>
                                <td style="padding: 4px;">{p.coneLengthCpuMeters?.toFixed(1)}</td>
                                <td style="padding: 4px;">{p.coneLengthDeltaMeters?.toFixed(3)}</td>
                                <td style="padding: 4px;">{p.counts.mismatchPercent?.toFixed(2)}%</td>
                                <td style="padding: 4px;">{p.counts.maxAbs}</td>
                                <td style="padding: 4px;">{p.candidates.mismatchPercent?.toFixed(2)}%</td>
                                <td style="padding: 4px;">{p.candidates.comparedSlots}</td>
                            </tr>
                        {/each}
                    </tbody>
                </table>
            {/if}

            {#if gpuAlphaChain}
                <h2>GPU Alpha Chain Parity (production pipeline: ②+④+⑤ vs CPU oracle)</h2>
                {#each ['webgpu', 'webgl2'] as profile}
                    {@const p = gpuAlphaChain[profile]}
                    {#if p}
                        <h3 style="text-transform: uppercase;">{profile}</h3>
                        <table border="1" style="border-collapse: collapse; width: 60%; text-align: right;">
                            <thead><tr><th>Metric</th><th>Value</th></tr></thead>
                            <tbody>
                                <tr><th style="text-align: left; padding: 4px;">Phase length (CPU)</th><td style="padding: 4px;">{p.phaseLengthCpu}</td></tr>
                                <tr><th style="text-align: left; padding: 4px;">Phase length (GPU)</th><td style="padding: 4px;">{p.phaseLengthGpu}</td></tr>
                                <tr><th style="text-align: left; padding: 4px;">Azimuth mismatches</th><td style="padding: 4px; {p.azimuthMismatches === 0 ? 'color: green' : 'color: red'}">{p.azimuthMismatches}</td></tr>
                                <tr><th style="text-align: left; padding: 4px;">Alpha mismatches</th><td style="padding: 4px; {p.alphaMismatches === 0 ? 'color: green' : 'color: red'}">{p.alphaMismatches}</td></tr>
                                <tr><th style="text-align: left; padding: 4px;">Destination mismatches</th><td style="padding: 4px; {p.destMismatches === 0 ? 'color: green' : 'color: red'}">{p.destMismatches}</td></tr>
                                <tr><th style="text-align: left; padding: 4px;">Max azimuth diff</th><td style="padding: 4px;">{p.maxAzimuthDiff.toExponential(3)}</td></tr>
                                <tr><th style="text-align: left; padding: 4px;">Max alpha diff</th><td style="padding: 4px;">{p.maxAlphaDiff.toExponential(3)}</td></tr>
                            </tbody>
                        </table>
                    {/if}
                {/each}
            {/if}
        {/if}
	{/if}
</main>
