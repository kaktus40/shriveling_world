import type { ComputeResult } from '$lib/compute';
import { EARTH_RADIUS_METERS } from '$lib/shared';
import { APP_GLOBE_RADIUS } from './geometry';
import { projectAppEcefPoint, projectAppGeographicPoint } from './projection';
import type { AppProjectionMode } from './page';
import type { WorkspaceCitySummary } from '$lib/application/workspace';

/** Immutable 3D point used by the Babylon scene adapters. */
export type AppPoint3 = readonly [number, number, number];

/** RGB color tuple used by the Babylon scene adapters. */
export type AppColor3 = readonly [number, number, number];

/** One polyline ready to be turned into a Babylon lines mesh. */
export interface AppPolylineDescriptor {
        readonly name: string;
        readonly bufferOffset: number;
        readonly pointCount: number;
        readonly points: readonly AppPoint3[];
        readonly closed?: boolean;
}

/** One business layer surfaced by the operational app renderer. */
export interface AppBusinessLayerDescriptor {
        readonly name: string;
        readonly color: AppColor3;
        readonly opacity?: number;
        readonly polylines: readonly AppPolylineDescriptor[];
}

/** One filled country mesh surfaced by the operational app renderer. */
export interface AppCountryMeshDescriptor {
        readonly name: string;
        readonly color: AppColor3;
        readonly opacity?: number;
        readonly positions: Float32Array;
        readonly uvs: Float32Array;
        readonly indices: Uint32Array;
}

/** One cone mesh surfaced by the operational app renderer. */
export interface AppConeMeshDescriptor {
        readonly name: string;
        readonly cityIndex: number;
        readonly cityCode: number;
        readonly color: AppColor3;
        readonly opacity?: number;
        readonly apex: AppPoint3;
        readonly bufferOffset: number;
        readonly sampleCount: number;
        readonly rimPoints: readonly AppPoint3[];
}

const ecefScale = APP_GLOBE_RADIUS / EARTH_RADIUS_METERS;

/** Converts one ECEF point in meters to the app globe space. */
export function ecefToAppPoint(xMeters: number, yMeters: number, zMeters: number): AppPoint3 {
        return [xMeters * ecefScale, yMeters * ecefScale, zMeters * ecefScale];
}

/** Builds the real business layers consumed by the Babylon scene. */
export function buildAppBusinessLayers(
        result: ComputeResult | null,
        projectionStart: AppProjectionMode = 'none',
        projectionEnd: AppProjectionMode = 'equirectangular',
        projectionPercent = 50,
        focusCityIndex: number | null = null,
): readonly AppBusinessLayerDescriptor[] {
        if (!result) {
                return [];
        }

        const layers: AppBusinessLayerDescriptor[] = [];

        for (const [runIndex, geojsonRun] of result.geojsonRuns.entries()) {
                const isFocused = focusCityIndex === runIndex;
                const boundaryColor: AppColor3 = isFocused ? [0.7, 0.9, 1] : [0.58, 0.8, 0.96];
                const boundaryOpacity = isFocused ? 0.86 : 0.66;
                if (geojsonRun.boundaryRaycast) {
                        const points: AppPoint3[] = [];
                        const boundary = geojsonRun.boundaryRaycast.townBoundaryEcef;
                        for (let offset = 0; offset < boundary.length; offset += 4) {
                                points.push(projectAppEcefPoint(
                                        boundary[offset],
                                        boundary[offset + 1],
                                        boundary[offset + 2],
                                        projectionStart,
                                        projectionEnd,
                                        projectionPercent,
                                ));
                        }
                        if (points.length > 1) {
                                points.push(points[0]);
                        }
                        layers.push({
                                name: `boundary-${runIndex}-${geojsonRun.fileName}`,
                                color: boundaryColor,
                                opacity: boundaryOpacity,
                                polylines: [{
                                        name: `boundary-${runIndex}`,
                                        bufferOffset: 0, // Need actual offset calculation
                                        pointCount: geojsonRun.boundaryRaycast.azimuthIntervalCount,
                                        points,
                                        closed: true
                                }],
                        });
                }
        }

        if (result.curveGeometry) {
                const points: AppPoint3[] = [];
                for (let offset = 0; offset < result.curveGeometry.positions.length; offset += 4) {
                        points.push([
                                result.curveGeometry.positions[offset] * ecefScale,
                                result.curveGeometry.positions[offset + 1] * ecefScale,
                                result.curveGeometry.positions[offset + 2] * ecefScale,
                        ]);
                }
                layers.push({
                        name: 'curve-geometry',
                        color: [0.37, 0.89, 0.65],
                        opacity: 0.72,
                        polylines: [{
                                name: 'curves',
                                bufferOffset: 0, // Need actual offset calculation
                                pointCount: result.curveGeometry.pointsPerCurve + 1,
                                points,
                        }],
                });
        }

        return layers;
}

/**
 * Builds the Babylon country-mesh descriptors from the final country geometry.
 */
export function buildAppCountryMeshDescriptors(
        result: ComputeResult | null,
        projectionStart: AppProjectionMode = 'none',
        projectionEnd: AppProjectionMode = 'equirectangular',
        projectionPercent = 50,
): readonly AppCountryMeshDescriptor[] {
        if (!result) {
                return [];
        }

        const descriptors: AppCountryMeshDescriptor[] = [];
        for (const [runIndex, geojsonRun] of result.geojsonRuns.entries()) {
                const countryGeometries =
                        geojsonRun.finalCountries?.countryGeometries ??
                        geojsonRun.boundaryPrecompute.countryGeometries;
                for (const [countryIndex, countryGeometry] of countryGeometries.entries()) {
                        const positions = geojsonRun.finalCountries
                                ? scaleCountryGeometryToApp(countryGeometry.vertices)
                                : projectCountryGeometry(countryGeometry.vertices, projectionStart, projectionEnd, projectionPercent);
                        descriptors.push({
                                name: `countries-${runIndex}-${geojsonRun.fileName}-${countryGeometry.sourceFeatureId}-${countryGeometry.sourceContourId}-${countryIndex}`,
                                color: [0.22, 0.58, 0.75],
                                opacity: 0.24,
                                positions,
                                uvs: new Float32Array(countryGeometry.uvs),
                                indices: new Uint32Array(countryGeometry.indexes),
                        });
                }
        }

        return descriptors;
}

function scaleCountryGeometryToApp(vertices: Float32Array): Float32Array {
        const scaledPositions = new Float32Array(vertices.length);
        for (let vertexIndex = 0; vertexIndex < vertices.length; vertexIndex += 3) {
                scaledPositions[vertexIndex] = vertices[vertexIndex] * ecefScale;
                scaledPositions[vertexIndex + 1] = vertices[vertexIndex + 1] * ecefScale;
                scaledPositions[vertexIndex + 2] = vertices[vertexIndex + 2] * ecefScale;
        }
        return scaledPositions;
}

function projectCountryGeometry(
        vertices: Float32Array,
        projectionStart: AppProjectionMode,
        projectionEnd: AppProjectionMode,
        projectionPercent: number,
): Float32Array {
        const projectedPositions = new Float32Array(vertices.length);
        for (let vertexIndex = 0; vertexIndex < vertices.length; vertexIndex += 3) {
                const [x, y, z] = projectAppGeographicPoint(
                        vertices[vertexIndex],
                        vertices[vertexIndex + 1],
                        vertices[vertexIndex + 2],
                        projectionStart,
                        projectionEnd,
                        projectionPercent,
                );
                projectedPositions[vertexIndex] = x;
                projectedPositions[vertexIndex + 1] = y;
                projectedPositions[vertexIndex + 2] = z;
        }
        return projectedPositions;
}

/**
 * Builds the Babylon cone-mesh descriptors from the final cone geometry.
 */
export function buildAppConeMeshDescriptors(
        result: ComputeResult | null,
        cities: readonly WorkspaceCitySummary[],
        projectionStart: AppProjectionMode = 'none',
        projectionEnd: AppProjectionMode = 'equirectangular',
        projectionPercent = 50,
        focusCityIndex: number | null = null,
        queryMatchedCityIndexes: readonly number[] = [],
): readonly AppConeMeshDescriptor[] {
        if (!result || cities.length === 0) {
                return [];
        }

        const descriptors: AppConeMeshDescriptor[] = [];
        const queryMatchedCityIndexSet = new Set(queryMatchedCityIndexes);
        for (const [runIndex, geojsonRun] of result.geojsonRuns.entries()) {
                const finalCones = geojsonRun.finalCones;
                if (!finalCones || finalCones.azimuthSampleCount <= 0) {
                        continue;
                }
                
                const cityCount = Math.min(finalCones.cityCount, cities.length);
                const sampleCount = finalCones.azimuthSampleCount;

                for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
                        const city = cities[cityIndex];
                        if (!city) {
                                continue;
                        }
                        const isFocused = focusCityIndex === city.cityIndex;
                        const isMatched = queryMatchedCityIndexSet.has(city.cityIndex);
                        const coneColor: AppColor3 = isFocused
                                ? [1, 0.83, 0.36]
                                : isMatched
                                        ? [0.96, 0.73, 0.35]
                                        : [0.9, 0.7, 0.32];
                        const coneOpacity = isFocused ? 0.88 : 0.68;
                        
                        const bufferOffset = cityIndex * sampleCount * 16; 
                        const rimPoints: AppPoint3[] = [];
                        for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
                                const offset = bufferOffset + sampleIndex * 4;
                                rimPoints.push([
                                        finalCones.finalConeGeometryEcef[offset] * ecefScale,
                                        finalCones.finalConeGeometryEcef[offset + 1] * ecefScale,
                                        finalCones.finalConeGeometryEcef[offset + 2] * ecefScale,
                                ]);
                        }

                        descriptors.push({
                                name: `final-cones-${runIndex}-${geojsonRun.fileName}-${city.cityIndex}`,
                                cityIndex: city.cityIndex,
                                cityCode: city.cityCode,
                                color: coneColor,
                                opacity: coneOpacity,
                                apex: projectAppGeographicPoint(
                                        city.longitudeRadians,
                                        city.latitudeRadians,
                                        0,
                                        projectionStart,
                                        projectionEnd,
                                        projectionPercent,
                                ),
                                bufferOffset,
                                sampleCount,
                                rimPoints,
                        });
                }
        }

        return descriptors;
}
