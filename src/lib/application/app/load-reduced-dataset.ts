import type GeoJSON from 'geojson';
import { inflate } from 'pako';
import {
	ingestDataset,
	identifyScientificDatasetFiles,
	prepareDataset,
	type SourceCityRecord,
	type PreparedDataset,
	type SourceDataset,
	type SourceEdgeRecord,
	type SourceFile,
} from '$lib/domain/data';
import { prepareBoundaryPrecompute, type CountryRenderPreGeometry } from '$lib/domain/geojson';
import { parseCsv, toFiniteNumber } from './csv';
import { REDUCED_APP_DATASET_KEY, createReducedAppDataset } from './datasets';
import demoCountryGeojsonText from './demo-countries.geojson?raw';

/** Dataset archive name used by the bundled World_1M app option. */
export const WORLD_APP_DATASET_KEY = 'World_1M';

/** App dataset selection exposed by the shell. */
export type AppDatasetKey = string;

/** Reduced dataset returned by the app shell loader. */
export interface PreparedAppDataset extends PreparedDataset {
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly countryCount: number;
	readonly countryGeojson: GeoJSON.FeatureCollection;
	readonly appDatasetKey: AppDatasetKey;
}

/** Progress callback used while loading the selected app dataset. */
export interface AppDatasetLoadEventPhase {
	readonly kind: 'phase';
	readonly phaseIndex: number;
	readonly phaseCount: number;
}

/** Diagnostic emitted while parsing a dataset bundle. */
export interface AppDatasetLoadEventIssue {
	readonly kind: 'issue';
	readonly level: 'warning' | 'error';
	readonly message: string;
	readonly source?: string;
}

/** Event emitted while loading the selected app dataset. */
export type AppDatasetLoadProgress = (
	event: number | AppDatasetLoadEventPhase | AppDatasetLoadEventIssue,
) => void | Promise<void>;

/** Timing diagnostic emitted while loading the selected app dataset. */
export interface AppDatasetLoadTimingEvent {
	readonly kind: 'timing';
	readonly stage: string;
	readonly durationMs: number;
}

/** Timing callback used to expose sub-stage durations for diagnostics. */
export type AppDatasetLoadTiming = (event: AppDatasetLoadTimingEvent) => void | Promise<void>;

interface BundledDatasetEntry {
	name: string;
	text: string;
}

interface ParsedCsvBundle {
	file: SourceFile;
	headers: readonly string[];
	records: readonly Record<string, string>[];
}

interface DatasetParseContext {
	readonly datasetKey: string;
	readonly report: AppDatasetLoadProgress | undefined;
	readonly timing: AppDatasetLoadTiming | undefined;
}

async function emitPhase(report: AppDatasetLoadProgress | undefined, phaseIndex: number, phaseCount: number): Promise<void> {
	await report?.({ kind: 'phase', phaseIndex, phaseCount });
}

async function emitIssue(
	report: AppDatasetLoadProgress | undefined,
	level: 'warning' | 'error',
	message: string,
	source?: string,
): Promise<void> {
	await report?.({ kind: 'issue', level, message, source });
}

async function emitTiming(
	report: AppDatasetLoadTiming | undefined,
	stage: string,
	durationMs: number,
): Promise<void> {
	await report?.({ kind: 'timing', stage, durationMs });
}

async function yieldToBrowser(): Promise<void> {
	await new Promise<void>((resolve) => {
		if (typeof requestAnimationFrame === 'function') {
			requestAnimationFrame(() => resolve());
			return;
		}
		setTimeout(resolve, 0);
	});
}

function normalizeHeader(header: string): string {
	return header.trim().toLowerCase();
}

function createHeaderLookup(headers: readonly string[]): Map<string, string> {
	const lookup = new Map<string, string>();
	for (const header of headers) {
		lookup.set(normalizeHeader(header), header);
	}
	return lookup;
}

function readRecordValue(record: Record<string, string>, keys: readonly string[]): string | undefined {
	for (const key of keys) {
		const value = record[key]?.trim();
		if (value) {
			return value;
		}
	}
	return undefined;
}

function readRecordNumber(record: Record<string, string>, keys: readonly string[]): number | null {
	const value = readRecordValue(record, keys);
	return value === undefined ? null : toFiniteNumber(value);
}

function listParsedCsvFiles(files: readonly SourceFile[]): ParsedCsvBundle[] {
	return files
		.filter((file) => file.name.toLowerCase().endsWith('.csv'))
		.map((file) => {
			const csv = parseCsv(file.text);
			return {
				file,
				headers: csv.headers,
				records: csv.records,
			};
		});
}

function getPopulationYears(headers: readonly string[]): number[] {
	return headers
		.filter((header) => /^pop\d{4}$/i.test(header))
		.map((header) => Number(header.slice(3)))
		.sort((left, right) => left - right);
}

function buildYearlyRoadAlphaDegrees(record: Record<string, string>, years: readonly number[]): Record<number, number> {
	const values = years
		.map((year) => toFiniteNumber(record[`pop${year}`]))
		.filter((value): value is number => value !== null);
	if (values.length === 0) {
		return {};
	}
	const min = Math.min(...values);
	const max = Math.max(...values);
	const span = max - min || 1;
	const result: Record<number, number> = {};
	for (const year of years) {
		const population = toFiniteNumber(record[`pop${year}`]);
		if (population === null) {
			continue;
		}
		const normalized = (population - min) / span;
		result[year] = 6 + normalized * 10;
	}
	return result;
}

function scoreCityCsv(bundle: ParsedCsvBundle): number {
	const lookup = createHeaderLookup(bundle.headers);
	let score = 0;
	if (lookup.has('citycode')) {
		score += 4;
	}
	if (lookup.has('cityname') || lookup.has('name')) {
		score += 3;
	}
	if (lookup.has('latitude') || lookup.has('lat')) {
		score += 3;
	}
	if (lookup.has('longitude') || lookup.has('lon')) {
		score += 3;
	}
	if (bundle.headers.some((header) => /^pop\d{4}$/i.test(header))) {
		score += 1;
	}
	return score;
}

function scorePopulationCsv(bundle: ParsedCsvBundle): number {
	const lookup = createHeaderLookup(bundle.headers);
	let score = 0;
	if (lookup.has('citycode')) {
		score += 4;
	}
	if (bundle.headers.some((header) => /^pop\d{4}$/i.test(header))) {
		score += 6;
	}
	return score;
}

function scoreNetworkCsv(bundle: ParsedCsvBundle): number {
	const lookup = createHeaderLookup(bundle.headers);
	let score = 0;
	if (lookup.has('citycodeori') || lookup.has('origincode')) {
		score += 4;
	}
	if (lookup.has('citycodedes') || lookup.has('destinationcode')) {
		score += 4;
	}
	return score;
}

function pickBestCsvBundle(bundles: readonly ParsedCsvBundle[], scoreFn: (bundle: ParsedCsvBundle) => number): ParsedCsvBundle | null {
	let bestBundle: ParsedCsvBundle | null = null;
	let bestScore = 0;
	for (const bundle of bundles) {
		const score = scoreFn(bundle);
		if (score > bestScore) {
			bestScore = score;
			bestBundle = bundle;
		}
	}
	return bestBundle;
}

async function parseSourceDatasetFromBundle(
	context: DatasetParseContext,
	files: readonly SourceFile[],
): Promise<SourceDataset> {
	const parseStarted = performance.now();
	const csvStarted = performance.now();
	const csvBundles = listParsedCsvFiles(files);
	await emitTiming(context.timing, 'parse-source-csv-files', performance.now() - csvStarted);
	const identifyStarted = performance.now();
	const scientificManifest = identifyScientificDatasetFiles(files);
	for (const diagnostic of scientificManifest.diagnostics) {
		await emitIssue(context.report, diagnostic.level, diagnostic.message, diagnostic.source);
	}
	if (!scientificManifest.valid) {
		throw new Error(`Dataset "${context.datasetKey}" does not satisfy the scientific dataset file contract.`);
	}
	const findCsvBundle = (fileName: string): ParsedCsvBundle | null =>
		csvBundles.find((bundle) => bundle.file.name === fileName) ?? null;
	const cityCsv = findCsvBundle(scientificManifest.required.cities?.file.name ?? '') ?? pickBestCsvBundle(csvBundles, scoreCityCsv);
	if (!cityCsv) {
		throw new Error(`Unable to identify a city CSV file for dataset "${context.datasetKey}"`);
	}

	const populationCsv = findCsvBundle(scientificManifest.required.populations?.file.name ?? '') ?? cityCsv;
	const networkCsv = findCsvBundle(scientificManifest.required.transportNetwork?.file.name ?? '') ?? pickBestCsvBundle(csvBundles, scoreNetworkCsv);
	if (!networkCsv) {
		throw new Error(`Unable to identify a transport network CSV file for dataset "${context.datasetKey}"`);
	}
	await emitTiming(context.timing, 'identify-source-csv-files', performance.now() - identifyStarted);

	const populationIndexStarted = performance.now();
	const cityPopulationYears = getPopulationYears(cityCsv.headers);
	const populationYears = cityPopulationYears.length > 0 ? cityPopulationYears : getPopulationYears(populationCsv.headers);
	const populationByCityCode = new Map<string, Record<string, string>>();

	for (const record of populationCsv.records) {
		const cityCode = readRecordValue(record, ['cityCode', 'code']);
		if (!cityCode) {
			continue;
		}
		populationByCityCode.set(cityCode, record);
	}
	await emitTiming(context.timing, 'index-population-records', performance.now() - populationIndexStarted);

	const citiesStarted = performance.now();
	const cities: SourceCityRecord[] = [];
	for (const record of cityCsv.records) {
		const cityCode = readRecordValue(record, ['cityCode', 'code']);
		const name = readRecordValue(record, ['cityName', 'name', 'city']);
		const latitudeDegrees = readRecordNumber(record, ['latitude', 'lat']);
		const longitudeDegrees = readRecordNumber(record, ['longitude', 'lon']);
		if (!cityCode || !name || latitudeDegrees === null || longitudeDegrees === null) {
			await emitIssue(
				context.report,
				'warning',
				'Skipped a city row with missing code, name, or coordinates.',
				cityCsv.file.name,
			);
			continue;
		}
		const populationRecord = cityPopulationYears.length > 0 ? record : populationByCityCode.get(cityCode);
		if (populationYears.length > 0 && !populationRecord) {
			await emitIssue(
				context.report,
				'warning',
				`No population row matched city code ${cityCode}; yearly alphas default to zero.`,
				populationCsv.file.name,
			);
		}
		cities.push({
			code: cityCode,
			name,
			latitudeDegrees,
			longitudeDegrees,
			yearlyRoadAlphaDegrees: buildYearlyRoadAlphaDegrees(populationRecord ?? {}, populationYears),
		});
	}
	await emitTiming(context.timing, 'build-source-cities', performance.now() - citiesStarted);

	const edgesStarted = performance.now();
	const cityCodeSet = new Set(cities.map((city) => city.code));

	const edges: SourceEdgeRecord[] = [];
	for (const record of networkCsv.records) {
		const originCode = readRecordValue(record, ['cityCodeOri', 'originCode', 'originCityCode']);
		const destinationCode = readRecordValue(record, ['cityCodeDes', 'destinationCode', 'destinationCityCode']);
		if (!originCode || !destinationCode) {
			await emitIssue(
				context.report,
				'warning',
				'Skipped a network row with missing origin or destination city code.',
				networkCsv.file.name,
			);
			continue;
		}
		if (!cityCodeSet.has(originCode) || !cityCodeSet.has(destinationCode)) {
			await emitIssue(
				context.report,
				'warning',
				`Skipped an edge outside the selected city subset: ${originCode} -> ${destinationCode}.`,
				networkCsv.file.name,
			);
			continue;
		}
		edges.push({ originCode, destinationCode });
	}
	await emitTiming(context.timing, 'build-source-edges', performance.now() - edgesStarted);
	await emitTiming(context.timing, 'parse-source-dataset-total', performance.now() - parseStarted);

	return {
		datasetKey: context.datasetKey,
		cities,
		edges,
	};
}

function loadBundledCountryGeojson(files: readonly SourceFile[]): GeoJSON.FeatureCollection {
	const geojsonSource =
		files.find((file) => file.name.toLowerCase().endsWith('.geojson')) ??
		files.find((file) => file.name.toLowerCase().endsWith('.json'));
	if (!geojsonSource) {
		throw new Error('Unable to identify a GeoJSON boundary file in the dataset bundle.');
	}
	const geojson = JSON.parse(geojsonSource.text) as GeoJSON.FeatureCollection;
	if (geojson.type !== 'FeatureCollection') {
		throw new Error(`Dataset boundary file "${geojsonSource.name}" is not a FeatureCollection.`);
	}
	return geojson;
}

/** Loads the bundled dataset catalog for application routes. */
export async function loadDatasetCatalog(fetchFn: typeof fetch): Promise<string[]> {
	const response = await fetchFn('/datasets/datasets.json');
	if (!response.ok) {
		throw new Error(`Unable to list bundled datasets: ${response.status} ${response.statusText}`);
	}
	return (await response.json()) as string[];
}

/** Loads one compressed dataset archive and returns its source files. */
export async function loadBundledDatasetFiles(fetchFn: typeof fetch, datasetKey: string): Promise<SourceFile[]> {
	const response = await fetchFn(`/datasets/${encodeURIComponent(datasetKey)}`);
	if (!response.ok) {
		throw new Error(`Unable to load dataset "${datasetKey}": ${response.status} ${response.statusText}`);
	}

	const compressed = new Uint8Array(await response.arrayBuffer());
	const decoded = new TextDecoder('utf8').decode(inflate(compressed));
	const entries = JSON.parse(decoded) as BundledDatasetEntry[];
	return entries.map(({ name, text }) => ({ name, text }));
}

function loadCountryGeojson(
	datasetKey: string,
	files: readonly SourceFile[] | null,
): GeoJSON.FeatureCollection {
	if (datasetKey === REDUCED_APP_DATASET_KEY) {
		return JSON.parse(demoCountryGeojsonText) as GeoJSON.FeatureCollection;
	}
	if (!files) {
		throw new Error(`Dataset "${datasetKey}" did not provide any source files.`);
	}
	return loadBundledCountryGeojson(files);
}

async function buildSourceDataset(datasetKey: string, files: readonly SourceFile[] | null): Promise<SourceDataset> {
	if (datasetKey === REDUCED_APP_DATASET_KEY) {
		return createReducedAppDataset();
	}
	if (!files) {
		throw new Error(`Dataset "${datasetKey}" did not provide any source files.`);
	}
	return parseSourceDatasetFromBundle({ datasetKey, report: undefined, timing: undefined }, files);
}

/**
 * Loads and prepares one of the bundled datasets used by the app shell.
 *
 * @param datasetKey Dataset archive name or the built-in reduced dataset key.
 * @param onProgress Progress callback for the loading modal.
 * @param fetchFn Fetch implementation provided by SvelteKit or the browser.
 * @returns Prepared data, GeoJSON boundaries, and country render geometry.
 */
export async function loadAppDataset(
	datasetKey: AppDatasetKey,
	onProgress?: AppDatasetLoadProgress,
	fetchFn: typeof fetch = fetch,
	onTiming?: AppDatasetLoadTiming,
): Promise<PreparedAppDataset> {
	const totalStarted = performance.now();
	await emitPhase(onProgress, 0, 6);
	const bundledFilesStarted = performance.now();
	const bundledFiles = datasetKey === REDUCED_APP_DATASET_KEY ? null : await loadBundledDatasetFiles(fetchFn, datasetKey);
	await emitTiming(onTiming, 'load-bundled-files', performance.now() - bundledFilesStarted);
	const sourceStarted = performance.now();
	const source =
		datasetKey === REDUCED_APP_DATASET_KEY
			? await buildSourceDataset(datasetKey, bundledFiles)
			: await parseSourceDatasetFromBundle({ datasetKey, report: onProgress, timing: onTiming }, bundledFiles ?? []);
	await emitTiming(onTiming, 'build-source-dataset', performance.now() - sourceStarted);
	await emitPhase(onProgress, 1, 6);
	await yieldToBrowser();
	const ingestStarted = performance.now();
	const ingested = ingestDataset(source);
	await emitTiming(onTiming, 'ingest-dataset', performance.now() - ingestStarted);
	await emitPhase(onProgress, 2, 6);
	await yieldToBrowser();
	const prepareStarted = performance.now();
	const prepared = prepareDataset(ingested);
	await emitTiming(onTiming, 'prepare-dataset', performance.now() - prepareStarted);
	await emitPhase(onProgress, 3, 6);
	await yieldToBrowser();
	const geojsonStarted = performance.now();
	const countryGeojson = loadCountryGeojson(datasetKey, bundledFiles);
	await emitTiming(onTiming, 'load-country-geojson', performance.now() - geojsonStarted);
	await emitPhase(onProgress, 4, 6);
	await yieldToBrowser();
	const boundaryStarted = performance.now();
	const boundary = prepareBoundaryPrecompute(countryGeojson, {
		countryExtrusionHeightMeters: 0.04,
	});
	await emitTiming(onTiming, 'prepare-boundary-precompute', performance.now() - boundaryStarted);
	await emitPhase(onProgress, 5, 6);
	await emitTiming(onTiming, 'total', performance.now() - totalStarted);
	return {
		...prepared,
		appDatasetKey: datasetKey,
		countryGeometries: boundary.countryGeometries,
		countryCount: boundary.countryGeometries.length,
		countryGeojson,
	};
}

/** Loads and prepares the built-in reduced dataset used by the app shell. */
export function loadReducedAppDataset(onProgress?: AppDatasetLoadProgress): Promise<PreparedAppDataset> {
	return loadAppDataset(REDUCED_APP_DATASET_KEY, onProgress);
}

/** Loads and prepares the bundled world dataset used by the app shell. */
export function loadWorldAppDataset(onProgress?: AppDatasetLoadProgress): Promise<PreparedAppDataset> {
	return loadAppDataset(WORLD_APP_DATASET_KEY, onProgress);
}
