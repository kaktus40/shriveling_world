<script lang="ts">
	import { onMount } from 'svelte';
	import { runGpuAlphaChainParity } from '$lib/benchmarks/gpu-alpha-chain-parity';
	import type { GpuAlphaChainParityReport } from '$lib/benchmarks/gpu-alpha-chain-parity';

	let status = $state('Initializing...');
	let report = $state<GpuAlphaChainParityReport | null>(null);

	async function loadDatasetFiles() {
		const files = ['cities.csv', 'transport_network.csv', 'population.csv', 'countries.geojson', 'transport_modes.csv', 'transport_mode_speed.csv'];
		return Promise.all(
			files.map(async (name) => {
				const response = await fetch(`/synthetic-dataset/perf-${name}`);
				return { name, text: await response.text() };
			}),
		);
	}

	onMount(async () => {
		try {
			status = 'Loading dataset...';
			const syntheticFiles = await loadDatasetFiles();
			status = 'Running GPU alpha chain parity test...';
			report = await runGpuAlphaChainParity(syntheticFiles);

			if (report.status === 'success') {
				status = 'Complete.';
			} else if (report.status === 'compute-unavailable') {
				status = `Skipped: ${report.skipReason}`;
			} else {
				status = `Error: ${report.error}`;
			}
		} catch (e) {
			status = `Error: ${e}`;
		}
	});
</script>

<main style="padding: 20px; font-family: sans-serif;">
	<h1>GPU Alpha Chain Parity</h1>
	<p>Status: {status}</p>

	{#if report}
		<h2>Dataset</h2>
		<table border="1" style="border-collapse: collapse; width: 40%; text-align: right;">
			<tbody>
				<tr><th style="text-align: left; padding: 4px;">Cities</th><td style="padding: 4px;">{report.cityCount}</td></tr>
				<tr><th style="text-align: left; padding: 4px;">Edges</th><td style="padding: 4px;">{report.edgeCount}</td></tr>
				<tr><th style="text-align: left; padding: 4px;">Years</th><td style="padding: 4px;">{report.yearCount}</td></tr>
			</tbody>
		</table>

		<h2>Timings</h2>
		<table border="1" style="border-collapse: collapse; width: 50%; text-align: right;">
			<thead>
				<tr><th>Step</th><th>CPU (ms)</th><th>GPU (ms)</th></tr>
			</thead>
			<tbody>
				<tr><th style="text-align: left; padding: 4px;">Atlas build</th><td style="padding: 4px;">{report.timings.cpuAtlasMs}</td><td style="padding: 4px;">-</td></tr>
				<tr><th style="text-align: left; padding: 4px;">Mode table</th><td style="padding: 4px;">{report.timings.cpuModeTableMs}</td><td style="padding: 4px;">-</td></tr>
				<tr><th style="text-align: left; padding: 4px;">Phase (native dispatch)</th><td style="padding: 4px;">-</td><td style="padding: 4px;">{report.timings.gpuNativeMs}</td></tr>
				<tr><th style="text-align: left; padding: 4px;">Phase (with readback)</th><td style="padding: 4px;">{report.timings.cpuPhaseMs}</td><td style="padding: 4px;">{report.timings.gpuPhaseMs}</td></tr>
				<tr><th style="text-align: left; padding: 4px;"><b>Total</b></th><td style="padding: 4px;"><b>{report.timings.cpuTotalMs}</b></td><td style="padding: 4px;"><b>{report.timings.gpuTotalMs}</b></td></tr>
			</tbody>
		</table>

		{#if report.timings.gpuNativeMs > 0}
			{@const overhead = report.timings.gpuPhaseMs - report.timings.gpuNativeMs}
			{@const overheadPercent = (overhead / report.timings.gpuPhaseMs * 100).toFixed(1)}
			<p style="margin-top: 20px;">
				<strong>Readback overhead:</strong> {overhead} ms ({overheadPercent}% of total GPU time)
			</p>
		{/if}

		{#if report.parity}
			<h2>Parity</h2>
			<table border="1" style="border-collapse: collapse; width: 60%; text-align: right;">
				<thead>
					<tr><th>Metric</th><th>Value</th></tr>
				</thead>
				<tbody>
					<tr><th style="text-align: left; padding: 4px;">Phase length (CPU)</th><td style="padding: 4px;">{report.parity.phaseLengthCpu}</td></tr>
					<tr><th style="text-align: left; padding: 4px;">Phase length (GPU)</th><td style="padding: 4px;">{report.parity.phaseLengthGpu}</td></tr>
					<tr><th style="text-align: left; padding: 4px;">Azimuth mismatches</th><td style="padding: 4px; {report.parity.azimuthMismatches === 0 ? 'color: green' : 'color: red'}">{report.parity.azimuthMismatches}</td></tr>
					<tr><th style="text-align: left; padding: 4px;">Alpha mismatches</th><td style="padding: 4px; {report.parity.alphaMismatches === 0 ? 'color: green' : 'color: red'}">{report.parity.alphaMismatches}</td></tr>
					<tr><th style="text-align: left; padding: 4px;">Destination mismatches</th><td style="padding: 4px; {report.parity.destMismatches === 0 ? 'color: green' : 'color: red'}">{report.parity.destMismatches}</td></tr>
					<tr><th style="text-align: left; padding: 4px;">Max azimuth diff</th><td style="padding: 4px;">{report.parity.maxAzimuthDiff.toExponential(3)}</td></tr>
					<tr><th style="text-align: left; padding: 4px;">Max alpha diff</th><td style="padding: 4px;">{report.parity.maxAlphaDiff.toExponential(3)}</td></tr>
				</tbody>
			</table>
		{/if}
	{/if}
</main>
