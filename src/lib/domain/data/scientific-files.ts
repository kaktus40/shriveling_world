import Papa from 'papaparse';
import type {
	ScientificDatasetExtraCityFile,
	ScientificDatasetFileDiagnostic,
	ScientificDatasetFileKind,
	ScientificDatasetFileManifest,
	ScientificDatasetFileMatch,
	ScientificDatasetGeoJsonFile,
	SourceFile,
} from './types';

const REQUIRED_COLUMNS: Record<ScientificDatasetFileKind, readonly string[]> = {
	cities: ['citycode', 'latitude', 'longitude', 'radius'],
	transportModeSpeeds: ['transportmodecode', 'year', 'speedkph'],
	transportModes: ['code', 'name', 'terrestrial'],
	transportNetwork: ['transportmodecode', 'citycodedes', 'citycodeori'],
	populations: ['citycode'],
};

const SPECIFIC_KINDS: readonly ScientificDatasetFileKind[] = [
	'cities',
	'transportModeSpeeds',
	'transportModes',
	'transportNetwork',
];

function parseCsvHeaders(text: string): readonly string[] {
	const parsed = Papa.parse<Record<string, string>>(text, {
		header: true,
		dynamicTyping: false,
		skipEmptyLines: true,
		preview: 1,
	});
	return (parsed.meta.fields ?? []).map((header) => header.trim()).filter((header) => header.length > 0);
}

function normalizedHeaderSet(headers: readonly string[]): ReadonlySet<string> {
	return new Set(headers.map((header) => header.trim().toLowerCase()));
}

function hasRequiredColumns(headers: readonly string[], kind: ScientificDatasetFileKind): boolean {
	const normalized = normalizedHeaderSet(headers);
	return REQUIRED_COLUMNS[kind].every((column) => normalized.has(column));
}

function isCsv(file: SourceFile): boolean {
	return file.name.toLowerCase().endsWith('.csv');
}

function isJsonLike(file: SourceFile): boolean {
	const name = file.name.toLowerCase();
	return name.endsWith('.geojson') || name.endsWith('.json');
}

function isGeoJsonFeatureCollection(file: SourceFile): boolean {
	if (!isJsonLike(file)) return false;
	try {
		const parsed = JSON.parse(file.text) as { readonly type?: unknown };
		return parsed.type === 'FeatureCollection';
	} catch {
		return false;
	}
}

function isPopulationLike(file: SourceFile, headers: readonly string[]): boolean {
	const lowerName = file.name.toLowerCase();
	return lowerName.includes('population') || headers.some((header) => /^pop\d{4}$/i.test(header));
}

function matchSpecificKind(headers: readonly string[]): ScientificDatasetFileKind | null {
	for (const kind of SPECIFIC_KINDS) {
		if (hasRequiredColumns(headers, kind)) {
			return kind;
		}
	}
	return null;
}

export function identifyScientificDatasetFiles(files: readonly SourceFile[]): ScientificDatasetFileManifest {
	const diagnostics: ScientificDatasetFileDiagnostic[] = [];
	const required: Partial<Record<ScientificDatasetFileKind, ScientificDatasetFileMatch>> = {};
	const unmatchedCityFiles: ScientificDatasetExtraCityFile[] = [];
	const csvFiles = files.filter(isCsv).map((file) => ({ file, headers: parseCsvHeaders(file.text) }));
	const geoJsonFiles: ScientificDatasetGeoJsonFile[] = files
		.filter(isGeoJsonFeatureCollection)
		.map((file) => ({ file }));
	const geojson = geoJsonFiles[0] ?? null;
	if (geoJsonFiles.length > 1) {
		diagnostics.push({
			level: 'warning',
			message: `Ignored ${geoJsonFiles.length - 1} duplicate GeoJSON boundary file(s); using ${geojson?.file.name}.`,
		});
	}

	for (const candidate of csvFiles) {
		const kind = matchSpecificKind(candidate.headers);
		if (kind !== null) {
			if (required[kind] !== undefined) {
				diagnostics.push({
					level: 'warning',
					message: `Ignored duplicate ${kind} CSV; using ${required[kind]?.file.name}.`,
					source: candidate.file.name,
				});
				continue;
			}
			required[kind] = { kind, file: candidate.file, headers: candidate.headers };
			continue;
		}

		if (hasRequiredColumns(candidate.headers, 'populations')) {
			unmatchedCityFiles.push(candidate);
		}
	}

	const explicitPopulationIndex = unmatchedCityFiles.findIndex((candidate) => isPopulationLike(candidate.file, candidate.headers));
	const populationIndex = explicitPopulationIndex >= 0 ? explicitPopulationIndex : unmatchedCityFiles.length > 0 ? 0 : -1;
	const extraCityFiles: ScientificDatasetExtraCityFile[] = [];
	for (let index = 0; index < unmatchedCityFiles.length; index += 1) {
		const candidate = unmatchedCityFiles[index];
		if (index === populationIndex) {
			required.populations = { kind: 'populations', file: candidate.file, headers: candidate.headers };
			if (explicitPopulationIndex < 0) {
				diagnostics.push({
					level: 'warning',
					message: 'Population CSV identified by cityCode only; use a population filename or popYYYY columns to avoid ambiguity.',
					source: candidate.file.name,
				});
			}
			continue;
		}
		extraCityFiles.push(candidate);
	}

	for (const kind of Object.keys(REQUIRED_COLUMNS) as ScientificDatasetFileKind[]) {
		if (required[kind] === undefined) {
			diagnostics.push({
				level: 'error',
				message: `Missing required ${kind} CSV with columns: ${REQUIRED_COLUMNS[kind].join(', ')}.`,
			});
		}
	}
	if (geojson === null) {
		diagnostics.push({
			level: 'error',
			message: 'Missing required GeoJSON FeatureCollection boundary file.',
		});
	}

	return {
		required,
		geojson,
		extraCityFiles,
		diagnostics,
		valid: diagnostics.every((diagnostic) => diagnostic.level !== 'error'),
	};
}
