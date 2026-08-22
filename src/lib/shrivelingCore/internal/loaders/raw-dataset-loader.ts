import { prepareBoundaryPrecompute } from '$lib/domain/geography/precompute';
import { pointInRing } from '$lib/domain/geography/geometry';
import {
	identifyScientificDatasetFiles,
	mergeScientificDatasetFiles,
	computeScientificTimeline,
	ingestDataset,
	prepareDataset,
	type SourceFile,
	type SourceEdgeRecord,
	type MergedScientificDataset,
	type ScientificDatasetTimeline,
} from '$lib/domain/dataset';
import type { PreparedAppDataset } from '$lib/application/app/dataset-loader';
import type { LoadDataProgressEvent } from '$lib/shrivelingCore/pipeline-host-api';
import type GeoJSON from 'geojson';

export interface LoadRawDatasetOptions {
	readonly onProgress?: (event: LoadDataProgressEvent) => void;
}

export async function loadRawDataset(
	csvFiles: ArrayBuffer[],
	geojsonBuffer: ArrayBuffer,
	options: LoadRawDatasetOptions = {},
): Promise<PreparedAppDataset> {
	const { onProgress } = options;
	const decoder = new TextDecoder('utf-8');
	const sourceFiles: SourceFile[] = csvFiles.map((buffer, index) => ({
		name: `csv-${index}.csv`,
		text: decoder.decode(buffer),
	}));
	if (geojsonBuffer.byteLength > 0) {
		sourceFiles.push({
			name: 'boundary.geojson',
			text: decoder.decode(geojsonBuffer),
		});
	}

	await onProgress?.({ kind: 'phase', phaseIndex: 0, phaseCount: 6, label: 'Identify dataset files' });
	const manifest = identifyScientificDatasetFiles(sourceFiles);
	for (const diagnostic of manifest.diagnostics) {
		onProgress?.({ kind: 'issue', level: diagnostic.level, message: diagnostic.message, source: diagnostic.source });
	}
	if (!manifest.valid) {
		throw new Error('Dataset files do not satisfy the scientific dataset file contract.');
	}

	const datasetKey = manifest.required.cities?.file.name ?? 'raw';
	await onProgress?.({ kind: 'phase', phaseIndex: 1, phaseCount: 6, label: 'Merge dataset files' });
	const merged = mergeScientificDatasetFiles(datasetKey, sourceFiles);
	const timeline = computeScientificTimeline(merged);

	await onProgress?.({ kind: 'phase', phaseIndex: 2, phaseCount: 6, label: 'Ingest dataset' });
	const sourceDataset = {
		datasetKey,
		cities: merged.cities.map((city) => ({
			code: String(city.cityCode),
			name: city.cityName,
			latitudeDegrees: city.latitude,
			longitudeDegrees: city.longitude,
			yearlyRoadAlphaDegrees: Object.fromEntries(
				timeline.years.map((year) => [year, (timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180 / Math.PI]),
			) as Record<number, number>,
		})),
		edges: merged.transportNetwork.map((edge) => ({
			originCode: String(edge.cityCodeOri),
			destinationCode: String(edge.cityCodeDes),
		})),
	};

	await onProgress?.({ kind: 'phase', phaseIndex: 3, phaseCount: 6, label: 'Prepare dataset' });
	const ingested = ingestDataset(sourceDataset);
	const prepared = prepareDataset(ingested);

	await onProgress?.({ kind: 'phase', phaseIndex: 4, phaseCount: 6, label: 'Load boundaries' });
	const countryGeojson = JSON.parse(decoder.decode(geojsonBuffer)) as GeoJSON.FeatureCollection;
	const boundary = await prepareBoundaryPrecompute(countryGeojson, {
		countryExtrusionHeightMeters: 0.04,
	});
	const cityContourIndexes = buildCityContourIndexes(prepared.cities, boundary.contours);

	await onProgress?.({ kind: 'phase', phaseIndex: 5, phaseCount: 6, label: 'Finalize dataset' });

	return {
		...prepared,
		scientificTimeline: timeline,
		scientificDataset: merged,
		appDatasetKey: datasetKey,
		countryGeometries: boundary.countryGeometries,
		countryCount: boundary.countryGeometries.length,
		countryGeojson,
		countryContourBuffer: boundary.countryContourBuffer,
		countryContourNVectorBuffer: boundary.countryContourNVectorBuffer,
		countryContourOffsets: boundary.countryContourOffsets,
		countryContourSizes: boundary.countryContourSizes,
		cityContourIndexes,
	};
}

function buildCityContourIndexes(
	cities: ReadonlyArray<{ readonly longitudeRadians: number; readonly latitudeRadians: number }>,
	contours: ReadonlyArray<{ readonly ring: readonly (readonly [number, number])[] }>,
): Int32Array {
	const indexes = new Int32Array(cities.length);
	indexes.fill(-1);
	for (let cityIndex = 0; cityIndex < cities.length; cityIndex += 1) {
		const city = cities[cityIndex];
		if (!city) continue;
		for (let contourIndex = 0; contourIndex < contours.length; contourIndex += 1) {
			const contour = contours[contourIndex];
			if (contour && pointInRing([city.longitudeRadians, city.latitudeRadians], contour.ring)) {
				indexes[cityIndex] = contourIndex;
				break;
			}
		}
	}
	return indexes;
}
