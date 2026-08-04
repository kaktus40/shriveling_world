import Delaunator from 'delaunator';
import type GeoJSON from 'geojson';
import { sphericalToEquirectangularUv } from '$lib/compute/shared/geo';
import {
	buildNVectorBuffer,
	degreesToRadians,
	densifyRing,
	generateInteriorPoints,
	openRing,
	pointInRing,
	triangleCentroid,
} from './geometry';
import type {
	BoundaryDiagnostic,
	BoundaryPrecompute,
	BoundaryPrecomputeOptions,
	CountryContour,
	CountryRenderPreGeometry,
	LonLatRadians,
} from './types';

const DEFAULT_OPTIONS: BoundaryPrecomputeOptions = {
	contourMaxSegmentRadians: degreesToRadians(5),
	interiorPointSpacingRadians: degreesToRadians(3),
	azimuthSampleCount: 360,
	countryExtrusionHeightMeters: 0,
};

function normalizeOptions(options: Partial<BoundaryPrecomputeOptions> = {}): BoundaryPrecomputeOptions {
	return {
		...DEFAULT_OPTIONS,
		...options,
	};
}

function toLonLatRing(positions: GeoJSON.Position[]): LonLatRadians[] {
	return positions
		.filter((position) => Number.isFinite(position[0]) && Number.isFinite(position[1]))
		.map((position) => [degreesToRadians(position[0]), degreesToRadians(position[1])]);
}

function extractFeatureContours(
	feature: GeoJSON.Feature,
	featureIndex: number,
	diagnostics: BoundaryDiagnostic[],
): CountryContour[] {
	const geometry = feature.geometry;
	if (!geometry) {
		diagnostics.push({ severity: 'warning', code: 'geojson-feature-without-geometry', featureIndex });
		return [];
	}

	const contours: CountryContour[] = [];
	if (geometry.type === 'Polygon') {
		const ring = openRing(toLonLatRing(geometry.coordinates[0]));
		if (ring.length >= 3) {
			contours.push({ featureIndex, contourIndex: 0, properties: feature.properties, ring });
		}
	} else if (geometry.type === 'MultiPolygon') {
		geometry.coordinates.forEach((polygon, contourIndex) => {
			const ring = openRing(toLonLatRing(polygon[0]));
			if (ring.length >= 3) {
				contours.push({ featureIndex, contourIndex, properties: feature.properties, ring });
			}
		});
	} else {
		diagnostics.push({
			severity: 'warning',
			code: 'unsupported-geojson-geometry',
			featureIndex,
		});
	}

	return contours;
}

/** Extracts external first-level contours from a GeoJSON feature collection. */
export function extractCountryContours(
	geojson: GeoJSON.FeatureCollection,
	diagnostics: BoundaryDiagnostic[] = [],
): CountryContour[] {
	if (geojson.type !== 'FeatureCollection') {
		diagnostics.push({ severity: 'error', code: 'geojson-not-feature-collection' });
		return [];
	}

	return geojson.features.flatMap((feature, featureIndex) => extractFeatureContours(feature, featureIndex, diagnostics));
}

/** Builds one renderable country mesh using a densified contour and one interior point. */
export function generateCountryGeometry(
	contour: CountryContour,
	options: BoundaryPrecomputeOptions,
	diagnostics: BoundaryDiagnostic[] = [],
): CountryRenderPreGeometry {
	const densifiedContour = densifyRing(contour.ring, options.contourMaxSegmentRadians);
	const interiorPoints = generateInteriorPoints(densifiedContour, options.interiorPointSpacingRadians);
	const triangulationPoints = [...densifiedContour, ...interiorPoints];
	const coords = Float64Array.from(triangulationPoints.flat());
	const triangles = new Delaunator(coords).triangles;
	const indexes: number[] = [];

	for (let triangleIndex = 0; triangleIndex < triangles.length; triangleIndex += 3) {
		const indexA = triangles[triangleIndex];
		const indexB = triangles[triangleIndex + 1];
		const indexC = triangles[triangleIndex + 2];
		const centroid = triangleCentroid(triangulationPoints, indexA, indexB, indexC);
		if (pointInRing(centroid, densifiedContour)) {
			indexes.push(indexA, indexB, indexC);
		}
	}

	if (indexes.length === 0) {
		diagnostics.push({
			severity: 'warning',
			code: 'country-contour-without-triangles',
			featureIndex: contour.featureIndex,
			contourIndex: contour.contourIndex,
		});
	}

	const bottomVertexCount = triangulationPoints.length;
	const vertices: number[] = [];
	const uvs: number[] = [];

	for (const [longitude, latitude] of triangulationPoints) {
		vertices.push(longitude, latitude, 0);
		const uv = sphericalToEquirectangularUv(longitude, latitude);
		uvs.push(uv.u, uv.v);
	}

	for (const [longitude, latitude] of triangulationPoints) {
		vertices.push(longitude, latitude, options.countryExtrusionHeightMeters);
		const uv = sphericalToEquirectangularUv(longitude, latitude);
		uvs.push(uv.u, uv.v);
	}

	const bottomTriangleIndexCount = indexes.length;
	for (let index = 0; index < bottomTriangleIndexCount; index += 3) {
		indexes.push(
			indexes[index] + bottomVertexCount,
			indexes[index + 1] + bottomVertexCount,
			indexes[index + 2] + bottomVertexCount,
		);
	}

	for (let index = 0; index < densifiedContour.length; index += 1) {
		const nextIndex = (index + 1) % densifiedContour.length;
		const topIndex = index + bottomVertexCount;
		const nextTopIndex = nextIndex + bottomVertexCount;
		indexes.push(index, nextIndex, topIndex, nextIndex, nextTopIndex, topIndex);
	}

	return {
		sourceFeatureId: contour.featureIndex,
		sourceContourId: contour.contourIndex,
		vertices: Float32Array.from(vertices),
		uvs: Float32Array.from(uvs),
		indexes: Uint32Array.from(indexes),
		extruded: {
			begin: bottomVertexCount * 3,
			end: bottomVertexCount * 6,
		},
		bottomVertexCount,
	};
}

function buildContourBuffers(contours: CountryContour[]): {
	buffer: Float32Array;
	nVectorBuffer: Float32Array;
	offsets: Int32Array;
	sizes: Int32Array;
} {
	const totalPointCount = contours.reduce((sum, contour) => sum + contour.ring.length, 0);
	const buffer = new Float32Array(totalPointCount * 2);
	const nVectorBuffer = new Float32Array(totalPointCount * 4);
	const offsets = new Int32Array(contours.length);
	const sizes = new Int32Array(contours.length);
	let pointOffset = 0;
	let coordinateOffset = 0;

	contours.forEach((contour, contourIndex) => {
		offsets[contourIndex] = pointOffset;
		sizes[contourIndex] = contour.ring.length;
		const nVectorFlat = buildNVectorBuffer(contour.ring);
		contour.ring.forEach(([longitude, latitude], ringIndex) => {
			buffer[coordinateOffset++] = longitude;
			buffer[coordinateOffset++] = latitude;
			const sourceOffset = ringIndex * 4;
			const destinationOffset = pointOffset * 4;
			nVectorBuffer[destinationOffset] = nVectorFlat[sourceOffset] ?? 0;
			nVectorBuffer[destinationOffset + 1] = nVectorFlat[sourceOffset + 1] ?? 0;
			nVectorBuffer[destinationOffset + 2] = nVectorFlat[sourceOffset + 2] ?? 0;
			nVectorBuffer[destinationOffset + 3] = 0;
			pointOffset += 1;
		});
	});

	return { buffer, nVectorBuffer, offsets, sizes };
}

function buildDensifiedContourBuffers(
	contours: CountryContour[],
	options: BoundaryPrecomputeOptions,
): {
	buffer: Float32Array;
	nVectorBuffer: Float32Array;
	offsets: Int32Array;
	sizes: Int32Array;
} {
	return buildContourBuffers(
		contours.map((contour) => ({
			...contour,
			ring: densifyRing(contour.ring, options.contourMaxSegmentRadians),
		})),
	);
}

async function yieldToBrowser(): Promise<void> {
	await new Promise<void>((resolve) => {
		setTimeout(resolve, 0);
	});
}

/** Prepares GeoJSON country meshes and contour buffers. */
export async function prepareBoundaryPrecompute(
	geojson: GeoJSON.FeatureCollection,
	options: Partial<BoundaryPrecomputeOptions> = {},
): Promise<BoundaryPrecompute> {
	const normalizedOptions = normalizeOptions(options);
	const diagnostics: BoundaryDiagnostic[] = [];
	const contours = extractCountryContours(geojson, diagnostics);
	const countryGeometries: CountryRenderPreGeometry[] = [];
	for (const contour of contours) {
		countryGeometries.push(generateCountryGeometry(contour, normalizedOptions, diagnostics));
		await yieldToBrowser();
	}
	const {
		buffer: countryContourBuffer,
		nVectorBuffer: countryContourNVectorBuffer,
		offsets: countryContourOffsets,
		sizes: countryContourSizes,
	} = buildDensifiedContourBuffers(contours, normalizedOptions);

	return {
		contours,
		countryGeometries,
		countryContourBuffer,
		countryContourNVectorBuffer,
		countryContourOffsets,
		countryContourSizes,
		cityContourIndexes: new Int32Array(0),
		townCountryIndexes: new Int32Array(0),
		townCountryAssociations: [],
		azimuthSampleCount: normalizedOptions.azimuthSampleCount,
		diagnostics,
	};
}
