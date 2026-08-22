import Papa from 'papaparse';
import { identifyScientificDatasetFiles } from './scientific-files';
import type {
	MergedScientificDataset,
	ScientificCityRecord,
	ScientificCsvRecord,
	ScientificDatasetFileDiagnostic,
	ScientificDatasetFileMatch,
	ScientificPopulationRecord,
	ScientificTransportModeRecord,
	ScientificTransportModeSpeedRecord,
	ScientificTransportNetworkEdge,
	SourceFile,
} from './types';

type MutableCity = {
	cityCode: number;
	cityName: string;
	latitude: number;
	longitude: number;
	radius: number;
	populations?: ScientificPopulationRecord;
	extraProperties: Record<string, ScientificCsvRecord>;
	edges: ScientificTransportNetworkEdge[];
};

function normalizeHistoricalCsvText(text: string): string {
	const lines = text.split(/\r?\n/);
	const header = lines[0] ?? '';
	if ((header.match(/,/g) ?? []).length === 0) {
		return text;
	}
	return lines.map((line) => {
		if (line.includes(',') || (line.match(/;/g) ?? []).length < 2) {
			return line;
		}
		const parts = line.split(';');
		return `${parts[0]},${parts[1]},${parts.slice(2).join(';')}`;
	}).join('\n');
}

function parseCsvRecords(file: SourceFile): Record<string, unknown>[] {
	const parsed = Papa.parse<Record<string, unknown>>(normalizeHistoricalCsvText(file.text), {
		header: true,
		dynamicTyping: true,
		skipEmptyLines: 'greedy',
		fastMode: true,
	});
	if (parsed.errors.length > 0) {
		throw new Error(`Unable to parse CSV "${file.name}": ${parsed.errors[0]?.message ?? 'unknown error'}`);
	}
	return parsed.data.filter((record) => Object.values(record).some((value) => value !== null && value !== undefined && value !== ''));
}

function normalizedRecord(record: Record<string, unknown>): Map<string, unknown> {
	const result = new Map<string, unknown>();
	for (const [key, value] of Object.entries(record)) {
		result.set(key.trim().toLowerCase(), value);
	}
	return result;
}

function readValue(record: Record<string, unknown>, keys: readonly string[]): unknown {
	const normalized = normalizedRecord(record);
	for (const key of keys) {
		const value = normalized.get(key.toLowerCase());
		if (value !== undefined && value !== null && value !== '') {
			return value;
		}
	}
	return undefined;
}

function readRequiredNumber(record: Record<string, unknown>, keys: readonly string[], source: string): number {
	const value = readValue(record, keys);
	const numberText = typeof value === 'string' ? value.split(';', 1)[0] : value;
	const numberValue = typeof numberText === 'number' ? numberText : Number(numberText);
	if (!Number.isFinite(numberValue)) {
		throw new Error(`Invalid numeric value for ${keys[0]} in ${source}.`);
	}
	return numberValue;
}

function readOptionalNumber(record: Record<string, unknown>, keys: readonly string[]): number | undefined {
	const value = readValue(record, keys);
	if (value === undefined) return undefined;
	const numberText = typeof value === 'string' ? value.split(';', 1)[0] : value;
	const numberValue = typeof numberText === 'number' ? numberText : Number(numberText);
	return Number.isFinite(numberValue) ? numberValue : undefined;
}

function readRequiredString(record: Record<string, unknown>, keys: readonly string[], source: string): string {
	const value = readValue(record, keys);
	if (value === undefined) {
		throw new Error(`Missing value for ${keys[0]} in ${source}.`);
	}
	return String(value).trim();
}

function readBoolean(record: Record<string, unknown>, keys: readonly string[], source: string): boolean {
	const value = readValue(record, keys);
	if (typeof value === 'boolean') return value;
	if (typeof value === 'number') return value !== 0;
	const text = String(value ?? '').trim().toLowerCase();
	if (['1', 'true', 'yes', 'y'].includes(text)) return true;
	if (['0', 'false', 'no', 'n'].includes(text)) return false;
	throw new Error(`Invalid boolean value for ${keys[0]} in ${source}.`);
}

function requireMatch<T extends ScientificDatasetFileMatch | undefined>(match: T, kind: string): NonNullable<T> {
	if (!match) {
		throw new Error(`Missing scientific dataset file: ${kind}.`);
	}
	return match as NonNullable<T>;
}

function parseCities(match: ScientificDatasetFileMatch): MutableCity[] {
	return parseCsvRecords(match.file).map((record) => ({
		cityCode: readRequiredNumber(record, ['cityCode'], match.file.name),
		cityName: readRequiredString(record, ['cityName', 'name', 'city'], match.file.name),
		latitude: readRequiredNumber(record, ['latitude'], match.file.name),
		longitude: readRequiredNumber(record, ['longitude'], match.file.name),
		radius: readOptionalNumber(record, ['radius']) ?? 1,
		extraProperties: {},
		edges: [],
	}));
}

function parseTransportModeSpeeds(match: ScientificDatasetFileMatch): ScientificTransportModeSpeedRecord[] {
	return parseCsvRecords(match.file)
		.map((record) => ({
			year: readRequiredNumber(record, ['year'], match.file.name),
			transportModeCode: readRequiredNumber(record, ['transportModeCode'], match.file.name),
			speedKPH: readRequiredNumber(record, ['speedKPH'], match.file.name),
		}))
		.sort((left, right) => left.transportModeCode - right.transportModeCode || left.year - right.year);
}

function parseTransportModes(
	match: ScientificDatasetFileMatch,
	speeds: readonly ScientificTransportModeSpeedRecord[],
): ScientificTransportModeRecord[] {
	const speedsByCode = new Map<number, ScientificTransportModeSpeedRecord[]>();
	for (const speed of speeds) {
		const list = speedsByCode.get(speed.transportModeCode) ?? [];
		list.push(speed);
		speedsByCode.set(speed.transportModeCode, list);
	}
	return parseCsvRecords(match.file).map((record) => {
		const code = readRequiredNumber(record, ['code'], match.file.name);
		return {
			code,
			name: readRequiredString(record, ['name'], match.file.name),
			terrestrial: readBoolean(record, ['terrestrial'], match.file.name),
			speedTab: [...(speedsByCode.get(code) ?? [])].sort((left, right) => left.year - right.year),
		};
	});
}

function parsePopulations(match: ScientificDatasetFileMatch): ScientificPopulationRecord[] {
	return parseCsvRecords(match.file).map((record) => ({
		...record,
		cityCode: readRequiredNumber(record, ['cityCode'], match.file.name),
	}));
}

function parseTransportNetwork(match: ScientificDatasetFileMatch): ScientificTransportNetworkEdge[] {
	return parseCsvRecords(match.file).map((record) => ({
		cityCodeOri: readRequiredNumber(record, ['cityCodeOri'], match.file.name),
		cityCodeDes: readRequiredNumber(record, ['cityCodeDes'], match.file.name),
		transportModeCode: readRequiredNumber(record, ['transportModeCode'], match.file.name),
		eYearBegin: readOptionalNumber(record, ['eYearBegin']),
		eYearEnd: readOptionalNumber(record, ['eYearEnd']),
	}));
}

function fileNamespace(name: string): string {
	return name.replace(/\.[^.]+$/, '');
}

export function mergeScientificDatasetFiles(datasetKey: string, files: readonly SourceFile[]): MergedScientificDataset {
	const manifest = identifyScientificDatasetFiles(files);
	if (!manifest.valid) {
		throw new Error(`Dataset "${datasetKey}" does not satisfy the scientific dataset file contract.`);
	}

	const diagnostics: ScientificDatasetFileDiagnostic[] = [...manifest.diagnostics];
	const cities = parseCities(requireMatch(manifest.required.cities, 'cities'));
	const transportModeSpeeds = parseTransportModeSpeeds(requireMatch(manifest.required.transportModeSpeeds, 'transportModeSpeeds'));
	const transportModes = parseTransportModes(requireMatch(manifest.required.transportModes, 'transportModes'), transportModeSpeeds);
	const populations = parsePopulations(requireMatch(manifest.required.populations, 'populations'));
	const rawNetwork = parseTransportNetwork(requireMatch(manifest.required.transportNetwork, 'transportNetwork'));

	const road = transportModes.find((mode) => mode.name === 'Road');
	if (!road) {
		throw new Error('Scientific dataset must contain a transport mode named Road.');
	}

	const citiesByCode = new Map(cities.map((city) => [city.cityCode, city]));
	const populationsByCityCode = new Map(populations.map((population) => [population.cityCode, population]));
	for (const city of cities) {
		const population = populationsByCityCode.get(city.cityCode);
		if (population) {
			city.populations = population;
		}
	}

	for (const extraFile of manifest.extraCityFiles) {
		const namespace = fileNamespace(extraFile.file.name);
		for (const record of parseCsvRecords(extraFile.file)) {
			const cityCode = readOptionalNumber(record, ['cityCode']);
			const city = cityCode === undefined ? undefined : citiesByCode.get(cityCode);
			if (!city) continue;
			city.extraProperties[namespace] = record;
		}
	}

	const transportNetwork: ScientificTransportNetworkEdge[] = [];
	for (const edge of rawNetwork) {
		const origin = citiesByCode.get(edge.cityCodeOri);
		const destination = citiesByCode.get(edge.cityCodeDes);
		if (!origin || !destination) {
			diagnostics.push({
				level: 'warning',
				message: `Skipped edge outside city list: ${edge.cityCodeOri} -> ${edge.cityCodeDes}.`,
			});
			continue;
		}
		const enrichedEdge: ScientificTransportNetworkEdge = {
			...edge,
			origCityInfo: origin,
			destCityInfo: destination,
		};
		transportNetwork.push(enrichedEdge);
		origin.edges.push(enrichedEdge);
		destination.edges.push(enrichedEdge);
	}

	return {
		datasetKey,
		cities,
		populations,
		transportModeSpeeds,
		transportModes,
		transportNetwork,
		roadCode: road.code,
		diagnostics,
	};
}
