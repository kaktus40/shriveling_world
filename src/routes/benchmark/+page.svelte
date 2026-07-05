<script lang="ts">
	import { onMount } from 'svelte';
	import {
		APP_DEFAULT_PROJECTION_SETTINGS,
		loadAppDataset,
		loadDatasetCatalog,
		type AppDatasetKey,
	} from '$lib/application/app';
	import { computeFinalCountriesCpu } from '$lib/domain/precompute/cpu/final-countries-cpu';

	type ProfileName = 'cpu' | 'webgl2' | 'webgpu';
	type RunSource = 'local' | 'imported';

	interface BenchmarkStep {
		readonly name: string;
		readonly durationMs: number;
	}

	interface BenchmarkReport {
		readonly profile: ProfileName;
		readonly datasetKey: string;
		readonly year: number | null;
		readonly projection: string;
		readonly countryReplayCount: number | null;
		readonly coneReplayCount: number | null;
		readonly coneDescriptorCount: number | null;
		readonly steps: readonly BenchmarkStep[];
		readonly notes?: string;
	}

	interface BenchmarkRun {
		readonly id: string;
		readonly timestampIso: string;
		readonly datasetKey: string;
		readonly source: RunSource;
		readonly reports: readonly BenchmarkReport[];
	}

	interface BenchmarkChartSnapshot {
		readonly scaleMode: 'linear' | 'log';
		readonly selectedDatasetKeys: readonly string[];
		readonly comparisonCount: number;
		readonly chartMaxMs: number;
		readonly svgMarkup: string | null;
	}

	interface BenchmarkHistoryExport {
		readonly version: number;
		readonly exportedAtIso: string;
		readonly selectedDatasetKeys: readonly string[];
		readonly comparisonChart: BenchmarkChartSnapshot | null;
		readonly runs: readonly BenchmarkRun[];
	}

	interface DatasetOption {
		readonly key: AppDatasetKey;
		readonly label: string;
	}

	const DEFAULT_BENCHMARK_DATASET = 'World_1M';
	const PROFILE_ORDER: readonly ProfileName[] = ['cpu', 'webgl2', 'webgpu'];
	const DATASET_PALETTE = ['#88d6d2', '#8fa2ff', '#f2c97d', '#ff9a8b', '#b38cff', '#9bf59c', '#ffc96e'];
	const HISTORY_STORAGE_KEY = 'shriveling-world-benchmark-history-v2';
	const SELECTION_STORAGE_KEY = 'shriveling-world-benchmark-selection-v2';
	const SCALE_STORAGE_KEY = 'shriveling-world-benchmark-scale-v1';

	let benchmarkFrame: HTMLIFrameElement | null = null;
	let comparisonChartElement = $state<SVGSVGElement | null>(null);
	let importInput: HTMLInputElement | null = null;
	let datasetOptions = $state<DatasetOption[]>([{ key: DEFAULT_BENCHMARK_DATASET, label: DEFAULT_BENCHMARK_DATASET }]);
	let selectedDatasetKey = $state<AppDatasetKey>(DEFAULT_BENCHMARK_DATASET);
	let selectedDatasetKeys = $state<AppDatasetKey[]>([DEFAULT_BENCHMARK_DATASET]);
	let loadingCatalog = $state(true);
	let running = $state(false);
	let status = $state('Ready to run benchmarks.');
	let errorMessage = $state<string | null>(null);
	let benchmarkHistory = $state<BenchmarkRun[]>([]);
	let startedAt = $state<string | null>(null);
	let lastRunDatasetKey = $state<AppDatasetKey | null>(null);
	let comparisonScaleMode = $state<'linear' | 'log'>('linear');

	function now(): number {
		return performance.now();
	}

	function delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}

	function formatMs(value: number): string {
		return `${value.toLocaleString('en-US')} ms`;
	}

	function formatIso(value: string): string {
		return new Date(value).toLocaleString('fr-FR');
	}

	function formatProfile(profile: ProfileName): string {
		switch (profile) {
			case 'cpu':
				return 'CPU oracle';
			case 'webgl2':
				return 'WebGL2';
			case 'webgpu':
				return 'WebGPU';
		}
	}

	function totalDuration(report: BenchmarkReport): number {
		return report.steps.reduce((sum, step) => sum + step.durationMs, 0);
	}

	function totalDurationAcrossReports(reports: readonly BenchmarkReport[]): number {
		return reports.reduce((sum, report) => sum + totalDuration(report), 0);
	}

	function uniqueStepNames(reports: readonly BenchmarkReport[]): readonly string[] {
		const names: string[] = [];
		for (const report of reports) {
			for (const step of report.steps) {
				if (!names.includes(step.name)) {
					names.push(step.name);
				}
			}
		}
		return names;
	}

	function getReportForProfile(reports: readonly BenchmarkReport[], profile: ProfileName): BenchmarkReport | undefined {
		return reports.find((report) => report.profile === profile);
	}

	function latestRunForDataset(datasetKey: string): BenchmarkRun | undefined {
		for (let index = benchmarkHistory.length - 1; index >= 0; index -= 1) {
			const run = benchmarkHistory[index];
			if (run.datasetKey === datasetKey) {
				return run;
			}
		}
		return undefined;
	}

	function selectedComparisonRuns(): BenchmarkRun[] {
		return selectedDatasetKeys.map((datasetKey) => latestRunForDataset(datasetKey)).filter((run): run is BenchmarkRun => run !== undefined);
	}

	function chartWidth(value: number, max: number): number {
		if (max <= 0) {
			return 0;
		}
		return Math.max(6, Math.round((value / max) * 100));
	}

	function datasetColor(index: number): string {
		return DATASET_PALETTE[index % DATASET_PALETTE.length] ?? '#88d6d2';
	}

	function profileTotal(report: BenchmarkReport | undefined): number {
		return report ? totalDuration(report) : 0;
	}

	function comparisonRowTotals(run: BenchmarkRun): number {
		return totalDurationAcrossReports(run.reports);
	}

	function comparisonChartMaxValue(runs: readonly BenchmarkRun[]): number {
		return runs.length > 0
			? Math.max(...runs.flatMap((run) => run.reports.map((report) => totalDuration(report))))
			: 0;
	}

	function comparisonChartWidth(value: number, max: number, innerWidth: number): number {
		if (max <= 0) {
			return 0;
		}
		return (value / max) * innerWidth;
	}

	function comparisonScaleValue(value: number, max: number): number {
		if (max <= 0) {
			return 0;
		}
		if (comparisonScaleMode === 'log') {
			const base = Math.log10(max + 1);
			if (base <= 0) {
				return 0;
			}
			return Math.log10(value + 1) / base;
		}
		return value / max;
	}

	function comparisonChartScaledWidth(value: number, max: number, innerWidth: number): number {
		return innerWidth * comparisonScaleValue(value, max);
	}

	function chartTicks(maxValue: number): number[] {
		if (maxValue <= 0) {
			return [0];
		}
		return [0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.round(maxValue * fraction));
	}

	function chartTickLabel(value: number): string {
		return formatMs(value);
	}

	function comparisonTickValues(maxValue: number): number[] {
		if (maxValue <= 0) {
			return [0];
		}
		if (comparisonScaleMode === 'linear') {
			return chartTicks(maxValue);
		}

		const ticks = [0];
		const exponents = Math.max(0, Math.ceil(Math.log10(maxValue + 1)));
		for (let exponent = 0; exponent <= exponents; exponent += 1) {
			const power = 10 ** exponent;
			if (power <= maxValue) {
				ticks.push(power);
			}
			const half = Math.round(power * 5);
			if (half <= maxValue && half > power) {
				ticks.push(half);
			}
		}
		const capped = [...new Set(ticks)].filter((value) => value <= maxValue).sort((left, right) => left - right);
		if (capped[capped.length - 1] !== maxValue) {
			capped.push(maxValue);
		}
		return capped;
	}

	function comparisonScaleLabel(): string {
		return comparisonScaleMode === 'log' ? 'Log' : 'Linear';
	}

	function createRunId(datasetKey: string): string {
		return `${datasetKey}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
	}

	function saveState(): void {
		if (typeof localStorage === 'undefined') {
			return;
		}
		localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(benchmarkHistory));
		localStorage.setItem(SELECTION_STORAGE_KEY, JSON.stringify(selectedDatasetKeys));
		localStorage.setItem(SCALE_STORAGE_KEY, comparisonScaleMode);
	}

	function restoreState(): void {
		if (typeof localStorage === 'undefined') {
			return;
		}

		try {
			const historyValue = localStorage.getItem(HISTORY_STORAGE_KEY);
			if (historyValue) {
				const parsed = JSON.parse(historyValue) as BenchmarkRun[];
				if (Array.isArray(parsed)) {
					benchmarkHistory = parsed.filter((entry) => typeof entry?.datasetKey === 'string' && Array.isArray(entry?.reports));
				}
			}
		} catch (error) {
			console.warn('Unable to restore benchmark history', error);
		}

		try {
			const selectionValue = localStorage.getItem(SELECTION_STORAGE_KEY);
			if (selectionValue) {
				const parsed = JSON.parse(selectionValue) as unknown;
				if (Array.isArray(parsed) && parsed.length > 0) {
					selectedDatasetKeys = parsed.filter((value): value is AppDatasetKey => typeof value === 'string');
					selectedDatasetKey = selectedDatasetKeys[0] ?? DEFAULT_BENCHMARK_DATASET;
				}
			}
			const scaleValue = localStorage.getItem(SCALE_STORAGE_KEY);
			if (scaleValue === 'linear' || scaleValue === 'log') {
				comparisonScaleMode = scaleValue;
			}
		} catch (error) {
			console.warn('Unable to restore benchmark selection', error);
		}
	}

	function appendRun(run: BenchmarkRun): void {
		benchmarkHistory = [...benchmarkHistory, run];
		lastRunDatasetKey = run.datasetKey;
		saveState();
	}

	function addDatasetToComparison(): void {
		if (!selectedDatasetKeys.includes(selectedDatasetKey)) {
			selectedDatasetKeys = [...selectedDatasetKeys, selectedDatasetKey];
			saveState();
		}
	}

	function removeDatasetFromComparison(datasetKey: AppDatasetKey): void {
		const nextSelection = selectedDatasetKeys.filter((entry) => entry !== datasetKey);
		selectedDatasetKeys = nextSelection.length > 0 ? nextSelection : [datasetKey];
		selectedDatasetKey = selectedDatasetKeys[0] ?? datasetKey;
		saveState();
	}

	function persistSelection(): void {
		saveState();
	}

	function setComparisonScaleMode(mode: 'linear' | 'log'): void {
		comparisonScaleMode = mode;
		saveState();
	}

	function buildChartSnapshot(): BenchmarkChartSnapshot | null {
		if (!comparisonChartElement || comparisonRuns.length === 0) {
			return null;
		}
		return {
			scaleMode: comparisonScaleMode,
			selectedDatasetKeys: [...selectedDatasetKeys],
			comparisonCount: comparisonRuns.length,
			chartMaxMs: comparisonChartMax,
			svgMarkup: comparisonChartElement.outerHTML,
		};
	}

	function downloadJson(filename: string, payload: unknown): void {
		const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = filename;
		link.click();
		URL.revokeObjectURL(url);
	}

	function exportHistory(): void {
		const exportedAtIso = new Date().toISOString();
		const payload: BenchmarkHistoryExport = {
			version: 3,
			exportedAtIso,
			selectedDatasetKeys,
			comparisonChart: buildChartSnapshot(),
			runs: benchmarkHistory,
		};
		downloadJson(`benchmark-history-${exportedAtIso.slice(0, 10)}.json`, payload);
	}

	function normalizeImportedReports(payload: unknown): BenchmarkRun[] {
		if (Array.isArray(payload)) {
			if (payload.length === 0) {
				return [];
			}
			if (payload.every((entry) => typeof entry === 'object' && entry !== null && 'reports' in entry)) {
				return payload as BenchmarkRun[];
			}
			if (payload.every((entry) => typeof entry === 'object' && entry !== null && 'profile' in entry)) {
				const reports = payload as BenchmarkReport[];
				const datasetKey = reports[0]?.datasetKey ?? DEFAULT_BENCHMARK_DATASET;
				return [
					{
						id: createRunId(datasetKey),
						timestampIso: new Date().toISOString(),
						datasetKey,
						source: 'imported',
						reports,
					},
				];
			}
		}

		if (typeof payload === 'object' && payload !== null) {
			const candidate = payload as {
				runs?: unknown;
				reports?: unknown;
				datasetKey?: unknown;
				timestampIso?: unknown;
				selectedDatasetKeys?: unknown;
				comparisonChart?: unknown;
			};
			if (Array.isArray(candidate.selectedDatasetKeys)) {
				selectedDatasetKeys = candidate.selectedDatasetKeys.filter((value): value is AppDatasetKey => typeof value === 'string');
				if (selectedDatasetKeys.length > 0) {
					selectedDatasetKey = selectedDatasetKeys[0] ?? DEFAULT_BENCHMARK_DATASET;
				}
			}
			if (typeof candidate.comparisonChart === 'object' && candidate.comparisonChart !== null) {
				const comparisonChart = candidate.comparisonChart as { scaleMode?: unknown };
				if (comparisonChart.scaleMode === 'linear' || comparisonChart.scaleMode === 'log') {
					comparisonScaleMode = comparisonChart.scaleMode;
				}
			}
			if (Array.isArray(candidate.runs)) {
				return normalizeImportedReports(candidate.runs);
			}
			if (Array.isArray(candidate.reports)) {
				return normalizeImportedReports(candidate.reports);
			}
			if (
				typeof candidate.datasetKey === 'string' &&
				typeof candidate.timestampIso === 'string' &&
				Array.isArray(candidate.reports)
			) {
				return [
					{
						id: createRunId(candidate.datasetKey),
						timestampIso: candidate.timestampIso,
						datasetKey: candidate.datasetKey,
						source: 'imported',
						reports: candidate.reports as BenchmarkReport[],
					},
				];
			}
		}

		return [];
	}

	async function handleImportFile(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) {
			return;
		}
		try {
			const text = await file.text();
			const payload = JSON.parse(text) as unknown;
			const importedRuns = normalizeImportedReports(payload);
			if (importedRuns.length === 0) {
				throw new Error('The file does not contain benchmark runs or reports.');
			}
			benchmarkHistory = [...benchmarkHistory, ...importedRuns];
			saveState();
			status = `Imported ${importedRuns.length} run${importedRuns.length > 1 ? 's' : ''}.`;
			errorMessage = null;
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Unable to import benchmark file.';
		}
	}

	function setBenchmarkFrameSource(url: string): Promise<Document> {
		if (!benchmarkFrame) {
			return Promise.reject(new Error('Benchmark frame is not mounted.'));
		}
		const frame = benchmarkFrame;

		return new Promise<Document>((resolve, reject) => {
			const timeout = window.setTimeout(() => {
				frame.removeEventListener('load', onLoad);
				reject(new Error('Timed out loading the benchmark frame.'));
			}, 60_000);

			const cleanup = (): void => {
				window.clearTimeout(timeout);
				frame.removeEventListener('load', onLoad);
			};

			const onLoad = (): void => {
				const doc = frame.contentDocument;
				if (!doc) {
					cleanup();
					reject(new Error('Benchmark frame document is unavailable.'));
					return;
				}
				cleanup();
				resolve(doc);
			};

			frame.addEventListener('load', onLoad, { once: true });
			frame.src = url;
		});
	}

	async function waitForCondition(predicate: () => boolean | Promise<boolean>, timeoutMs = 60_000): Promise<void> {
		const started = now();
		while (now() - started < timeoutMs) {
			if (await predicate()) {
				return;
			}
			await delay(50);
		}
		throw new Error('Timed out while waiting for the benchmark frame.');
	}

	function selectButton(doc: Document, label: string): HTMLButtonElement {
		const button = Array.from(doc.querySelectorAll('button')).find(
			(candidate) => candidate.textContent?.trim() === label,
		) as HTMLButtonElement | undefined;
		if (!button) {
			throw new Error(`Button "${label}" not found in benchmark frame.`);
		}
		return button;
	}

	function selectInput(doc: Document, selector: string): HTMLInputElement | HTMLSelectElement {
		const input = doc.querySelector(selector) as HTMLInputElement | HTMLSelectElement | null;
		if (!input) {
			throw new Error(`Element "${selector}" not found in benchmark frame.`);
		}
		return input;
	}

	async function getViewportText(doc: Document): Promise<string> {
		const viewport = doc.querySelector('[data-testid="babylon-viewport"]');
		return viewport?.textContent ?? '';
	}

	async function ensureSceneReady(doc: Document): Promise<void> {
		await waitForCondition(async () => (await getViewportText(doc)).includes('Scene ready: yes'));
	}

	async function openLaunchPanel(doc: Document): Promise<void> {
		if (doc.querySelector('section[aria-label="Dataset launch"]')) {
			return;
		}
		selectButton(doc, '⬚').click();
		await waitForCondition(() => Boolean(doc.querySelector('section[aria-label="Dataset launch"]')));
	}

	async function dismissSummaryModalIfPresent(doc: Document): Promise<void> {
		if (!doc.querySelector('[data-testid="dataset-summary-modal"]')) {
			return;
		}
		selectButton(doc, 'Continue').click();
		await waitForCondition(() => !doc.querySelector('[data-testid="dataset-summary-modal"]'));
	}

	async function selectProfile(doc: Document, profile: Exclude<ProfileName, 'cpu'>): Promise<void> {
		await openLaunchPanel(doc);
		const label = profile === 'webgpu' ? 'WebGPU' : 'WebGL2';
		selectButton(doc, label).click();
		await waitForCondition(() => selectButton(doc, label).classList.contains('active'));
	}

	async function loadBenchmarkDataset(doc: Document, datasetKey: string): Promise<void> {
		await openLaunchPanel(doc);
		selectButton(doc, datasetKey).click();
		selectButton(doc, 'Charger').click();
		await waitForCondition(() => (doc.querySelector('[data-testid="babylon-viewport"]')?.textContent ?? '').includes(`Dataset: ${datasetKey}`), 60_000);
		await waitForCondition(() => (doc.querySelector('[data-testid="babylon-viewport"]')?.textContent ?? '').includes('Cities injected:'), 60_000);
		await dismissSummaryModalIfPresent(doc);
	}

	async function benchmarkCpuOracle(datasetKey: string): Promise<BenchmarkReport> {
		const steps: BenchmarkStep[] = [];
		const loadStartedAt = now();
		const dataset = await loadAppDataset(datasetKey);
		steps.push({
			name: 'dataset-load',
			durationMs: Math.round(now() - loadStartedAt),
		});

		const finalStartedAt = now();
		computeFinalCountriesCpu(
			dataset.countryGeometries,
			'none',
			'none',
			100,
			APP_DEFAULT_PROJECTION_SETTINGS,
			APP_DEFAULT_PROJECTION_SETTINGS,
			5,
			dataset.appDatasetKey,
		);
		steps.push({
			name: 'country-finalization',
			durationMs: Math.round(now() - finalStartedAt),
		});

		return {
			profile: 'cpu',
			datasetKey: dataset.appDatasetKey,
			year: null,
			projection: 'CPU oracle',
			countryReplayCount: null,
			coneReplayCount: null,
			coneDescriptorCount: null,
			steps,
			notes: 'Browser-side CPU oracle benchmark, not a UI profile.',
		};
	}

	async function benchmarkProfile(doc: Document, datasetKey: string, profile: Exclude<ProfileName, 'cpu'>): Promise<BenchmarkReport> {
		await selectProfile(doc, profile);
		const steps: BenchmarkStep[] = [];
		await loadBenchmarkDataset(doc, datasetKey);

		const viewport = doc.querySelector('[data-testid="babylon-viewport"]') as HTMLElement;
		const yearRail = selectInput(doc, 'section[aria-label="Year control"] input[type="range"]') as HTMLInputElement;
		const replayBeforeYear = Number(viewport.getAttribute('data-country-replay-count') ?? '0');
		const currentYearIndex = Number(yearRail.value);
		const maxYearIndex = Number(yearRail.max || '0');
		const nextYearIndex = currentYearIndex < maxYearIndex ? currentYearIndex + 1 : Math.max(0, currentYearIndex - 1);

		steps.push(
			await measureStep('year-replay', async () => {
				yearRail.value = String(nextYearIndex);
				yearRail.dispatchEvent(new Event('input', { bubbles: true }));
				await waitForCondition(() => (viewport.textContent ?? '').includes('Year:'));
			}),
		);
		await waitForCondition(() => Number(viewport.getAttribute('data-country-replay-count') ?? '0') > replayBeforeYear);
		const targetYear = Number.parseInt(
			(viewport.querySelector('section[aria-label="Year control"] .summary > span')?.textContent ?? '').trim(),
			10,
		);

		const replayBeforeProjection = Number(viewport.getAttribute('data-country-replay-count') ?? '0');
		const projectionStart = selectInput(doc, '[data-testid="projection-start-select"]') as HTMLSelectElement;
		const projectionEnd = selectInput(doc, '[data-testid="projection-end-select"]') as HTMLSelectElement;
		const projectionPercent = selectInput(doc, '[data-testid="projection-percent-slider"]') as HTMLInputElement;
		const nextStart = projectionStart.value === 'equirectangular' ? 'Mercator' : 'equirectangular';
		const nextEnd = projectionEnd.value === 'Winkel' ? 'Eckert' : 'Winkel';
		const nextPercent = Number(projectionPercent.value) === 25 ? 75 : 25;

		steps.push(
			await measureStep('projection-replay', async () => {
				projectionStart.value = nextStart;
				projectionStart.dispatchEvent(new Event('change', { bubbles: true }));
				projectionEnd.value = nextEnd;
				projectionEnd.dispatchEvent(new Event('change', { bubbles: true }));
				projectionPercent.value = String(nextPercent);
				projectionPercent.dispatchEvent(new Event('input', { bubbles: true }));
				await waitForCondition(() => Number(viewport.getAttribute('data-country-replay-count') ?? '0') > replayBeforeProjection);
			}),
		);

		return {
			profile,
			datasetKey,
			year: Number.isFinite(targetYear) ? targetYear : null,
			projection: 'Mixed projection replay',
			countryReplayCount: Number(viewport.getAttribute('data-country-replay-count') ?? '0'),
			coneReplayCount: Number(viewport.getAttribute('data-cone-replay-count') ?? '0'),
			coneDescriptorCount: Number(viewport.getAttribute('data-cone-descriptor-count') ?? '0'),
			steps,
		};
	}

	async function measureStep(name: string, action: () => Promise<void>): Promise<BenchmarkStep> {
		const started = now();
		await action();
		return {
			name,
			durationMs: Math.round(now() - started),
		};
	}

	async function runDatasetBenchmark(datasetKey: string): Promise<BenchmarkRun> {
		const startedIso = new Date().toISOString();
		const cpuReport = await benchmarkCpuOracle(datasetKey);
		if (!benchmarkFrame) {
			throw new Error('Benchmark frame is not mounted.');
		}
		const doc = await setBenchmarkFrameSource(`/app?benchmark=${encodeURIComponent(datasetKey)}-${Date.now()}`);
		await ensureSceneReady(doc);
		const webgl2Report = await benchmarkProfile(doc, datasetKey, 'webgl2');
		const webgpuReport = await benchmarkProfile(doc, datasetKey, 'webgpu');
		return {
			id: createRunId(datasetKey),
			timestampIso: startedIso,
			datasetKey,
			source: 'local',
			reports: [cpuReport, webgl2Report, webgpuReport],
		};
	}

	async function runBenchmarks(): Promise<void> {
		if (running) {
			return;
		}
		running = true;
		errorMessage = null;
		status = `Running benchmark for ${selectedDatasetKeys.join(', ')}...`;
		startedAt = new Date().toISOString();

		try {
			const datasetsToRun = selectedDatasetKeys.length > 0 ? selectedDatasetKeys : [selectedDatasetKey];
			for (const datasetKey of datasetsToRun) {
				status = `Running benchmark for ${datasetKey}...`;
				const run = await runDatasetBenchmark(datasetKey);
				appendRun(run);
			}
			status = `Benchmark completed for ${datasetsToRun.length} dataset${datasetsToRun.length > 1 ? 's' : ''}.`;
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Unknown benchmark failure';
			errorMessage = message;
			status = 'Benchmark failed.';
		} finally {
			running = false;
		}
	}

	onMount(() => {
		restoreState();

		let cancelled = false;
		void loadDatasetCatalog(fetch)
			.then((catalog) => {
				if (cancelled) {
					return;
				}
				const options = catalog.length > 0 ? catalog : [DEFAULT_BENCHMARK_DATASET];
				datasetOptions = options.map((key) => ({ key, label: key }));
				if (!datasetOptions.some((option) => option.key === selectedDatasetKey)) {
					selectedDatasetKey = datasetOptions[0]?.key ?? DEFAULT_BENCHMARK_DATASET;
				}
				const validSelection = selectedDatasetKeys.filter((key) =>
					datasetOptions.some((option) => option.key === key),
				);
				selectedDatasetKeys = validSelection.length > 0 ? [...new Set(validSelection)] : [selectedDatasetKey];
			})
			.catch((error) => {
				console.error('Unable to load benchmark dataset catalog', error);
				if (!cancelled) {
					datasetOptions = [{ key: DEFAULT_BENCHMARK_DATASET, label: DEFAULT_BENCHMARK_DATASET }];
				}
			})
			.finally(() => {
				if (!cancelled) {
					loadingCatalog = false;
				}
			});

		return () => {
			cancelled = true;
		};
	});

	const comparisonRuns = $derived(selectedComparisonRuns());
	const comparisonStepNames = $derived(
		uniqueStepNames(comparisonRuns.flatMap((run) => run.reports)),
	);
	const comparisonChartMax = $derived(comparisonChartMaxValue(comparisonRuns));
	const comparisonChartHeight = $derived(88 + comparisonRuns.length * 80);
	const historyTotalMax = $derived(
		benchmarkHistory.length > 0
			? Math.max(...benchmarkHistory.map((run) => totalDurationAcrossReports(run.reports)))
			: 0,
	);
</script>

<svelte:head>
	<title>Benchmark</title>
	<meta
		name="description"
		content="Interactive benchmark page with dataset comparison, history, and import/export."
	/>
</svelte:head>

<main class="benchmark-page">
	<section class="hero">
		<div>
			<p class="eyebrow">Benchmark</p>
			<h1>Dataset timing lab</h1>
			<p class="lede">
				Choisis un ou plusieurs datasets, lance les tests dans l'iframe de l'application, puis
				compare les résultats avec des graphiques par profil et par dataset.
			</p>
		</div>
		<div class="status-panel">
			<div><span>Status</span><strong>{status}</strong></div>
			<div><span>Selection</span><strong>{selectedDatasetKeys.join(', ')}</strong></div>
			<div><span>History</span><strong>{benchmarkHistory.length} runs</strong></div>
			<div><span>Run started</span><strong>{startedAt ?? 'n/a'}</strong></div>
		</div>
	</section>

	<section class="card controls">
		<label>
			<span>Dataset</span>
			<select bind:value={selectedDatasetKey} disabled={running || loadingCatalog} onchange={persistSelection}>
				{#each datasetOptions as option}
					<option value={option.key}>{option.label}</option>
				{/each}
			</select>
		</label>

		<div class="actions">
			<div class="button-row">
				<button type="button" class="secondary" onclick={addDatasetToComparison} disabled={running || loadingCatalog}>
					Add to comparison
				</button>
				<button type="button" class="primary" onclick={runBenchmarks} disabled={running || loadingCatalog}>
					{#if running}
						Running...
					{:else}
						Run benchmarks
					{/if}
				</button>
			</div>
			<p class="hint">
				Le benchmark exécute les chemins réels de l'interface sur `/app` et produit un historique
				comparable pour CPU, WebGL2 et WebGPU.
			</p>
		</div>
	</section>

	<section class="card selection-card">
		<div class="section-head">
			<div>
				<p class="eyebrow">Comparison set</p>
				<h2>Selected datasets</h2>
			</div>
			<span>{selectedDatasetKeys.length} dataset{selectedDatasetKeys.length > 1 ? 's' : ''}</span>
		</div>
		<div class="chip-row">
			{#each selectedDatasetKeys as datasetKey}
				<button
					type="button"
					class="chip"
					onclick={() => removeDatasetFromComparison(datasetKey)}
					title="Remove from comparison"
				>
					{datasetKey} ×
				</button>
			{/each}
		</div>
	</section>

	<section class="card import-card">
		<div class="section-head">
			<div>
				<p class="eyebrow">Import</p>
				<h2>History import/export</h2>
			</div>
			<span>{benchmarkHistory.length} stored runs</span>
		</div>
		<div class="button-row">
			<label class="file-input">
				<span>Import JSON</span>
				<input bind:this={importInput} type="file" accept="application/json" onchange={handleImportFile} />
			</label>
			<button type="button" class="secondary" onclick={exportHistory} disabled={benchmarkHistory.length === 0}>
				Export history
			</button>
		</div>
		<p class="hint">
			L'import accepte le JSON historique de cette page ou le JSON brut généré par le benchmark Playwright.
		</p>
	</section>

	{#if errorMessage}
		<section class="card error" aria-live="polite">
			<strong>Benchmark error</strong>
			<p>{errorMessage}</p>
		</section>
	{/if}

	{#if comparisonRuns.length > 0}
		<section class="card svg-chart-card">
			<div class="section-head">
				<div>
					<p class="eyebrow">SVG chart</p>
					<h2>Comparative totals by dataset</h2>
				</div>
				<div class="chart-mode">
					<span>{comparisonRuns.length} dataset{comparisonRuns.length > 1 ? 's' : ''}</span>
					<span>{comparisonScaleLabel()}</span>
					<div class="mode-switch" role="group" aria-label="Chart scale">
						<button
							type="button"
							class:active={comparisonScaleMode === 'linear'}
							onclick={() => setComparisonScaleMode('linear')}
						>
							Linear
						</button>
						<button
							type="button"
							class:active={comparisonScaleMode === 'log'}
							onclick={() => setComparisonScaleMode('log')}
						>
							Log
						</button>
					</div>
				</div>
			</div>
			<div class="legend">
				{#each comparisonRuns as run, index}
					<div class="legend-item">
						<span class="swatch" style={`background:${datasetColor(index)}`}></span>
						<div>
							<strong>{run.datasetKey}</strong>
							<span>{formatMs(comparisonRowTotals(run))}</span>
						</div>
					</div>
				{/each}
			</div>
			<svg
				bind:this={comparisonChartElement}
				class="comparison-svg"
				viewBox={`0 0 1180 ${comparisonChartHeight}`}
				role="img"
				aria-label="Comparative dataset benchmark chart"
			>
				<rect x="0" y="0" width="1180" height={comparisonChartHeight} fill="transparent" />
				<g class="axis">
					<text x="182" y="12" class="axis-label source-axis" text-anchor="end">Source</text>
					{#each comparisonTickValues(comparisonChartMax) as tick}
						{@const tickX = 220 + comparisonChartScaledWidth(tick, comparisonChartMax, 900)}
						<line x1={tickX} y1="18" x2={tickX} y2={comparisonChartHeight - 26} class="grid-line" />
						<text x={tickX} y="14" class="axis-label" text-anchor="middle">{chartTickLabel(tick)}</text>
						<text x={tickX} y={comparisonChartHeight - 10} class="axis-label bottom" text-anchor="middle">{chartTickLabel(tick)}</text>
					{/each}
					<line x1="182" y1="18" x2="182" y2={comparisonChartHeight - 26} class="axis-line" />
					<line x1="220" y1="26" x2="1120" y2="26" class="axis-line" />
					<line x1="220" y1={comparisonChartHeight - 26} x2="1120" y2={comparisonChartHeight - 26} class="axis-line" />
				</g>
				{#each comparisonRuns as run, index}
					{@const rowY = 50 + index * 80}
					{@const rowMax = comparisonRowTotals(run)}
					{@const sourceColor = run.source === 'imported' ? 'rgba(143, 162, 255, 0.08)' : 'rgba(136, 214, 210, 0.08)'}
					{@const sourceAccent = run.source === 'imported' ? '#8fa2ff' : '#88d6d2'}
					<g transform={`translate(0, ${rowY})`}>
						<rect x="0" y="-10" width="1180" height="64" fill={sourceColor} />
						<line x1="0" y1="56" x2="1180" y2="56" class="row-divider" />
						<circle cx="16" cy="16" r="5" fill={sourceAccent} />
						<text x="30" y="8" class="source-label">
							{run.source === 'imported' ? 'Imported' : 'Local'}
						</text>
						<text x="182" y="26" class="source-axis-label" text-anchor="end">
							{run.source === 'imported' ? 'Imported' : 'Local'}
						</text>
						<text x="0" y="26" class="dataset-label">
							{run.datasetKey}
						</text>
						<text x="0" y="44" class="dataset-subtitle">
							{run.source === 'imported' ? 'Imported' : 'Local'} · {formatIso(run.timestampIso)}
						</text>
						{#each PROFILE_ORDER as profile, profileIndex}
							{@const report = getReportForProfile(run.reports, profile)}
							{@const value = profileTotal(report)}
							{@const barWidthValue = comparisonChartScaledWidth(value, comparisonChartMax, 900)}
							{@const barY = 8 + profileIndex * 20}
							<rect
								x="220"
								y={barY}
								width={barWidthValue}
								height="14"
								rx="9"
								class={`svg-bar profile-${profile}`}
							/>
							{#if barWidthValue > 50}
								<text x={220 + barWidthValue - 8} y={barY + 11} class="bar-label" text-anchor="end">
									{formatProfile(profile)} {formatMs(value)}
								</text>
							{/if}
						{/each}
						<text x="1136" y="18" class="row-total" text-anchor="end">{formatMs(rowMax)}</text>
					</g>
				{/each}
			</svg>
			<p class="hint">
				Les segments utilisent les couleurs des profils. Le sélecteur de mode modifie l'échelle du graphique comparatif.
			</p>
		</section>
	{/if}

	{#if comparisonRuns.length > 0}
		<section class="comparison-grid">
			{#each comparisonRuns as run}
				<article class="card dataset-card">
					<div class="section-head">
						<div>
							<p class="eyebrow">{run.source === 'imported' ? 'Imported run' : 'Latest run'}</p>
							<h2>{run.datasetKey}</h2>
						</div>
					<div class="dataset-meta">
						<span>{formatIso(run.timestampIso)}</span>
						<strong>{formatMs(totalDurationAcrossReports(run.reports))}</strong>
					</div>
				</div>
				<div class="report-metrics">
					{#each PROFILE_ORDER as profile}
						{@const report = getReportForProfile(run.reports, profile)}
						{#if report}
							<div class="report-metric">
								<span>{formatProfile(profile)}</span>
								<strong>C {report.countryReplayCount ?? 'n/a'} · K {report.coneReplayCount ?? 'n/a'} · D {report.coneDescriptorCount ?? 'n/a'}</strong>
							</div>
						{/if}
					{/each}
				</div>

				<div class="profile-bars">
						{#each PROFILE_ORDER as profile}
							{@const report = getReportForProfile(run.reports, profile)}
							{@const total = report ? totalDuration(report) : 0}
							<div class="profile-row">
								<span>{formatProfile(profile)}</span>
								<div class="track">
									<div
										class={`fill profile-${profile}`}
										style={`width:${chartWidth(total, Math.max(...run.reports.map((entry) => totalDuration(entry))))}%`}
									></div>
								</div>
								<strong>{report ? formatMs(total) : 'n/a'}</strong>
							</div>
						{/each}
					</div>

					<div class="step-section">
						{#each uniqueStepNames(run.reports) as stepName}
							<div class="step-block">
								<div class="step-title">{stepName}</div>
								<div class="step-bars">
									{#each PROFILE_ORDER as profile}
										{@const report = getReportForProfile(run.reports, profile)}
										{@const duration = report?.steps.find((step) => step.name === stepName)?.durationMs ?? 0}
										<div class="step-row">
											<span>{formatProfile(profile)}</span>
											<div class="track">
												<div
													class={`fill profile-${profile}`}
													style={`width:${chartWidth(duration, Math.max(...run.reports.map((candidate) => candidate.steps.find((step) => step.name === stepName)?.durationMs ?? 0))) }%`}
												></div>
											</div>
											<strong>{duration > 0 ? formatMs(duration) : 'n/a'}</strong>
										</div>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				</article>
			{/each}
		</section>
	{/if}

	{#if comparisonStepNames.length > 0}
		<section class="card overview-card">
			<div class="section-head">
				<div>
					<p class="eyebrow">Comparison</p>
					<h2>Step coverage</h2>
				</div>
				<span>{comparisonStepNames.length} distinct steps</span>
			</div>
			<div class="coverage-grid">
				{#each comparisonStepNames as stepName}
					<div class="coverage-pill">{stepName}</div>
				{/each}
			</div>
		</section>
	{/if}

	{#if benchmarkHistory.length > 0}
		<section class="card history-card">
			<div class="section-head">
				<div>
					<p class="eyebrow">History</p>
					<h2>Run history</h2>
				</div>
				<span>{benchmarkHistory.length} runs</span>
			</div>
			<div class="history-list">
				{#each [...benchmarkHistory].reverse() as run}
					<article class="history-item">
						<div class="history-head">
							<div>
								<strong>{run.datasetKey}</strong>
								<span>{formatIso(run.timestampIso)} · {run.source}</span>
							</div>
							<div class="history-total">{formatMs(totalDurationAcrossReports(run.reports))}</div>
						</div>
						<div class="history-bars">
							{#each PROFILE_ORDER as profile}
								{@const report = getReportForProfile(run.reports, profile)}
								{@const total = report ? totalDuration(report) : 0}
								<div class="history-row">
									<span>{formatProfile(profile)}</span>
									<div class="track">
										<div
											class={`fill profile-${profile}`}
											style={`width:${chartWidth(total, historyTotalMax)}%`}
										></div>
									</div>
									<strong>{report ? formatMs(total) : 'n/a'}</strong>
								</div>
							{/each}
						</div>
					</article>
				{/each}
			</div>
		</section>
	{/if}

	<iframe
		bind:this={benchmarkFrame}
		title="Benchmark app frame"
		class="benchmark-frame"
		aria-hidden="true"
	></iframe>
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
			radial-gradient(circle at top left, rgba(136, 214, 210, 0.16), transparent 30%),
			radial-gradient(circle at bottom right, rgba(143, 162, 255, 0.16), transparent 28%),
			linear-gradient(180deg, #061014 0%, #040608 100%);
		color: #e8f2f2;
	}

	.benchmark-page {
		min-height: 100vh;
		padding: 1.5rem;
		display: grid;
		gap: 1rem;
	}

	.hero {
		display: grid;
		gap: 1rem;
		grid-template-columns: minmax(0, 1.7fr) minmax(18rem, 0.9fr);
		align-items: start;
	}

	.eyebrow {
		margin: 0 0 0.35rem;
		text-transform: uppercase;
		letter-spacing: 0.12em;
		font-size: 0.72rem;
		color: #88d6d2;
	}

	h1,
	h2 {
		margin: 0;
	}

	h1 {
		font-size: clamp(2.2rem, 4vw, 4rem);
		line-height: 0.95;
	}

	.lede {
		max-width: 70ch;
		margin: 0.9rem 0 0;
		color: #b7cdd0;
		line-height: 1.6;
	}

	.card,
	.status-panel {
		border: 1px solid rgba(138, 168, 178, 0.18);
		border-radius: 1.1rem;
		background: rgba(9, 16, 20, 0.82);
		backdrop-filter: blur(16px);
		box-shadow: 0 1.5rem 4rem rgba(0, 0, 0, 0.28);
	}

	.status-panel {
		padding: 1rem;
		display: grid;
		gap: 0.7rem;
	}

	.status-panel div,
	.dataset-meta {
		display: grid;
		gap: 0.18rem;
	}

	.report-metrics {
		display: grid;
		gap: 0.45rem;
		margin: 0.8rem 0 1rem;
	}

	.report-metric {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.55rem 0.7rem;
		border-radius: 0.8rem;
		background: rgba(255, 255, 255, 0.03);
		border: 1px solid rgba(138, 168, 178, 0.12);
	}

	.report-metric strong {
		font-size: 0.88rem;
	}

	.status-panel span,
	.dataset-meta span,
	.profile-row span,
	.step-row span,
	.history-row span,
	.section-head span,
	.history-item span {
		color: #9cb3b8;
		font-size: 0.74rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}

	.controls,
	.import-card,
	.selection-card,
	.dataset-card,
	.overview-card,
	.history-card {
		padding: 1rem;
	}

	.controls {
		display: grid;
		grid-template-columns: minmax(16rem, 20rem) 1fr;
		gap: 1rem;
		align-items: end;
	}

	label {
		display: grid;
		gap: 0.4rem;
	}

	label span,
	.file-input span {
		color: #9cb3b8;
		font-size: 0.74rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}

	select,
	.file-input input[type='file'] {
		border-radius: 0.9rem;
		border: 1px solid rgba(138, 168, 178, 0.18);
		background: rgba(255, 255, 255, 0.04);
		color: #e8f2f2;
		padding: 0.72rem 0.85rem;
		font: inherit;
	}

	.actions {
		display: grid;
		gap: 0.55rem;
	}

	.button-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.65rem;
	}

	.primary,
	.secondary,
	.chip {
		border-radius: 999px;
		font: inherit;
		font-weight: 700;
		cursor: pointer;
	}

	.primary,
	.secondary {
		padding: 0.75rem 1.1rem;
		border: 1px solid transparent;
	}

	.primary {
		background: linear-gradient(135deg, #88d6d2, #65c39a);
		color: #041113;
	}

	.secondary {
		background: rgba(255, 255, 255, 0.04);
		border-color: rgba(138, 168, 178, 0.2);
		color: #e8f2f2;
	}

	.primary:disabled,
	.secondary:disabled {
		opacity: 0.65;
		cursor: wait;
	}

	.hint,
	.note {
		margin: 0;
		color: #b7cdd0;
		line-height: 1.55;
		font-size: 0.85rem;
	}

	.section-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1rem;
	}

	.chart-mode {
		display: inline-flex;
		align-items: center;
		gap: 0.65rem;
		flex-wrap: wrap;
		justify-content: flex-end;
	}

	.mode-switch {
		display: inline-flex;
		gap: 0.35rem;
		padding: 0.2rem;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.04);
		border: 1px solid rgba(138, 168, 178, 0.14);
	}

	.mode-switch button {
		border: 0;
		padding: 0.4rem 0.75rem;
		border-radius: 999px;
		background: transparent;
		color: #b7cdd0;
		font: inherit;
		font-weight: 700;
		cursor: pointer;
	}

	.mode-switch button.active {
		background: linear-gradient(135deg, #88d6d2, #65c39a);
		color: #041113;
	}

	.section-head strong,
	.section-head span,
	.dataset-meta strong,
	.profile-row strong,
	.step-row strong,
	.history-row strong,
	.history-total {
		font-variant-numeric: tabular-nums;
	}

	.chip-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.chip {
		border: 1px solid rgba(138, 168, 178, 0.22);
		background: rgba(255, 255, 255, 0.05);
		color: #dff5f4;
		padding: 0.45rem 0.75rem;
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.65rem;
		margin-bottom: 1rem;
	}

	.legend-item {
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.45rem 0.65rem;
		border-radius: 0.9rem;
		background: rgba(255, 255, 255, 0.04);
		border: 1px solid rgba(138, 168, 178, 0.12);
	}

	.legend-item div {
		display: grid;
		gap: 0.1rem;
	}

	.legend-item strong {
		font-size: 0.86rem;
	}

	.legend-item span {
		color: #9cb3b8;
		font-size: 0.74rem;
	}

	.swatch {
		width: 0.95rem;
		height: 0.95rem;
		border-radius: 999px;
		flex: 0 0 auto;
	}

	.comparison-svg {
		width: 100%;
		height: auto;
		overflow: visible;
	}

	.axis-line,
	.grid-line {
		stroke: rgba(138, 168, 178, 0.2);
		stroke-width: 1;
	}

	.grid-line {
		stroke-dasharray: 3 4;
	}

	.axis-label {
		fill: #9cb3b8;
		font-size: 11px;
	}

	.dataset-label {
		fill: #e8f2f2;
		font-size: 13px;
		font-weight: 700;
	}

	.dataset-subtitle {
		fill: #9cb3b8;
		font-size: 11px;
	}

	.source-label {
		fill: #dff5f4;
		font-size: 10px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}

	.source-axis-label {
		fill: #b7cdd0;
		font-size: 11px;
		font-weight: 700;
	}

	.source-axis {
		fill: #88d6d2;
		font-size: 10px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.12em;
	}

	.svg-bar {
		stroke: rgba(255, 255, 255, 0.18);
		stroke-width: 1;
	}

	.bar-label {
		fill: #041113;
		font-size: 11px;
		font-weight: 700;
		paint-order: stroke;
		stroke: rgba(255, 255, 255, 0.8);
		stroke-width: 2px;
		stroke-linejoin: round;
	}

	.row-total {
		fill: #e8f2f2;
		font-size: 12px;
		font-weight: 700;
	}

	.row-divider {
		stroke: rgba(138, 168, 178, 0.14);
		stroke-width: 1;
		stroke-dasharray: 4 4;
	}

	.file-input {
		display: grid;
		gap: 0.4rem;
	}

	.comparison-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
		gap: 1rem;
	}

	.svg-chart-card {
		padding: 1rem;
	}

	.profile-bars,
	.step-section,
	.history-bars,
	.history-list {
		display: grid;
		gap: 0.75rem;
	}

	.profile-row,
	.step-row,
	.history-row {
		display: grid;
		grid-template-columns: 9rem 1fr auto;
		gap: 0.75rem;
		align-items: center;
	}

	.track {
		height: 0.7rem;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.08);
		overflow: hidden;
	}

	.fill {
		height: 100%;
		border-radius: inherit;
		background: linear-gradient(90deg, currentColor, rgba(255, 255, 255, 0.12));
	}

	.profile-cpu {
		color: #f2c97d;
	}

	.profile-webgl2 {
		color: #88d6d2;
	}

	.profile-webgpu {
		color: #8fa2ff;
	}

	.step-block {
		display: grid;
		gap: 0.45rem;
		padding-top: 0.25rem;
		border-top: 1px solid rgba(138, 168, 178, 0.12);
	}

	.step-title {
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #9cb3b8;
	}

	.coverage-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.coverage-pill {
		padding: 0.4rem 0.7rem;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.05);
		border: 1px solid rgba(138, 168, 178, 0.14);
		color: #dff5f4;
		font-size: 0.82rem;
	}

	.history-item {
		padding: 0.9rem;
		border-radius: 1rem;
		background: rgba(255, 255, 255, 0.03);
		border: 1px solid rgba(138, 168, 178, 0.12);
		display: grid;
		gap: 0.85rem;
	}

	.history-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
	}

	.history-total {
		font-weight: 700;
	}

	.dataset-meta {
		justify-items: end;
		text-align: right;
	}

	.error {
		border-color: rgba(255, 122, 122, 0.28);
	}

	.benchmark-frame {
		position: fixed;
		left: -9999px;
		top: 0;
		width: 1440px;
		height: 900px;
		border: 0;
		opacity: 0.001;
		pointer-events: none;
	}

	@media (max-width: 900px) {
		.hero,
		.controls,
		.profile-row,
		.step-row,
		.history-row {
			grid-template-columns: 1fr;
		}
	}
</style>
