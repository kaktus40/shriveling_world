import {
	sampleAzimuthRadiansF32,
	selectConeAlphaRadians,
	TWO_PI_F32,
} from '$lib/domain/precompute/dynamic-town-lookups';
import { computePairDistanceAndAzimuthFromMatrices } from '$lib/domain/precompute/static-town-pair-metrics';
import { computeTransportAlpha } from '$lib/domain/data/scientific-precompute-math';

const f32 = (value: number): number => Math.fround(value);

const PI_F32 = f32(Math.PI);
const RAY_TRIANGLE_DETERMINANT_EPSILON = f32(1e-7);
const RAY_ORIGIN_EPSILON_METERS = f32(1e-5);
const NORMALIZE_SAFE_EPSILON = f32(1e-6);
const UNUSED_INDEX = 0xffffffff;

// ── Low-level GPU-contract mirror ─────────────────────────────────────────────

export interface FusedConesGpuBufferOptions {
	/** cityCount x 16, columns [north.xyz, east.xyz, down.xyz, summit.xyz] — same buffer the GPU reads. */
	readonly cityMatrices: Float32Array;
	/** Per-city links sorted by azimuth: pairs [azimuth, alpha]. */
	readonly cityLinks: Float32Array;
	/** cityCount x 2: [offset, count] per city. */
	readonly cityLinkRanges: Uint32Array;
	/** cityCount x neighborLimit, padded with UNUSED_INDEX. */
	readonly overlapCandidates: Uint32Array;
	/** cityCount entries. */
	readonly overlapCandidateCounts: Uint32Array;
	readonly roadAlpha: number;
	readonly coneLengthMeters: number;
	readonly attenuationRadians: number;
	readonly azimuthSampleCount: number;
	readonly neighborLimit: number;
	readonly stabilityLimit: number;
	/** 0 = bidirectional walk, 1 = exhaustive. */
	readonly algorithmMode: 0 | 1;
	/** Only compute the first `rayLimit` rays (city-major order). Defaults to all rays. */
	readonly rayLimit?: number;
	/** TEMP diagnostics: invoke for every candidate triangle of matching rays. */
	readonly debugCandidateTrace?: (rayIndex: number, candidate: { neighborIndex: number; fi: number; distance: number; accepted: boolean; depth: number }) => void;
}

interface NeighborWalkResult {
	readonly bestDistance: number;
	readonly bestFace: number;
	readonly testedCount: number;
}

function cross3(
	ax: number, ay: number, az: number,
	bx: number, by: number, bz: number,
): [number, number, number] {
	return [
		f32(f32(ay * bz) - f32(az * by)),
		f32(f32(az * bx) - f32(ax * bz)),
		f32(f32(ax * by) - f32(ay * bx)),
	];
}

function dot3(
	ax: number, ay: number, az: number,
	bx: number, by: number, bz: number,
): number {
	return f32(f32(f32(ax * bx) + f32(ay * by)) + f32(az * bz));
}

function length3(x: number, y: number, z: number): number {
	return f32(Math.sqrt(dot3(x, y, z, x, y, z)));
}

function normalizeSafe(x: number, y: number, z: number): [number, number, number] {
	const len = Math.max(length3(x, y, z), NORMALIZE_SAFE_EPSILON);
	return [f32(x / len), f32(y / len), f32(z / len)];
}

function normalizeAngleDelta(angle: number): number {
	let r = angle;
	if (r > PI_F32) {
		r = f32(r - TWO_PI_F32);
	}
	if (r < -PI_F32) {
		r = f32(r + TWO_PI_F32);
	}
	return r;
}

function positiveAngle(angle: number): number {
	let r = f32(angle % TWO_PI_F32);
	if (r < 0) {
		r = f32(r + TWO_PI_F32);
	}
	return r;
}

function safeModI32(value: number, modulus: number): number {
	let r = value % modulus;
	if (r < 0) {
		r = r + modulus;
	}
	return r;
}

/**
 * Pure-f32 CPU mirror of the fused-cones GPU pipeline
 * (pass A: alpha + raw rim from kernels/raw-cones/*, pass B: tCone from
 * kernels/cone-intersections/*). Test-only oracle: never used in production.
 * Output is a Float32Array of `rayCount x 4`: [rimX, rimY, rimZ, tCone] per ray.
 */
export function computeFusedConesFromGpuBuffers(options: FusedConesGpuBufferOptions): Float32Array {
	const {
		cityMatrices, cityLinks, cityLinkRanges,
		overlapCandidates, overlapCandidateCounts,
		roadAlpha, coneLengthMeters, attenuationRadians,
		azimuthSampleCount, neighborLimit, stabilityLimit,
		algorithmMode,
	} = options;
	const cityCount = Math.min(Math.floor(cityMatrices.length / 16), Math.floor(cityLinkRanges.length / 2));
	const totalRays = cityCount * azimuthSampleCount;
	const rayLimit = Math.min(Math.max(Math.floor(options.rayLimit ?? totalRays), 0), totalRays);
	if (cityCount <= 0 || azimuthSampleCount <= 0) {
		return new Float32Array(0);
	}

	// ── Precomputed per-city data (pure functions of the inputs) ──────────
	const summits = new Float32Array(cityCount * 3);
	const latLons = new Float32Array(cityCount * 2);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const base = cityIndex * 16;
		const sx = cityMatrices[base + 12] ?? 0;
		const sy = cityMatrices[base + 13] ?? 0;
		const sz = cityMatrices[base + 14] ?? 0;
		summits[cityIndex * 3] = sx;
		summits[cityIndex * 3 + 1] = sy;
		summits[cityIndex * 3 + 2] = sz;
		const [nx, ny, nz] = normalizeSafe(sx, sy, sz);
		latLons[cityIndex * 2] = f32(Math.asin(Math.max(-1, Math.min(1, ny))));
		latLons[cityIndex * 2 + 1] = f32(Math.atan2(nz, nx));
	}

	// ── Pass A: alpha + raw rim for ALL rays (neighbors of the subset need rims) ──
	const rim = new Float32Array(totalRays * 4);
	const azimuths = new Float32Array(azimuthSampleCount);
	for (let sampleIndex = 0; sampleIndex < azimuthSampleCount; sampleIndex += 1) {
		azimuths[sampleIndex] = sampleAzimuthRadiansF32(sampleIndex, azimuthSampleCount);
	}
	for (let rayIndex = 0; rayIndex < totalRays; rayIndex += 1) {
		const cityIndex = Math.floor(rayIndex / azimuthSampleCount);
		const sampleIndex = rayIndex % azimuthSampleCount;
		const azimuth = azimuths[sampleIndex] ?? 0;
		const alpha = selectConeAlphaRadians({
			sortedLinks: cityLinks,
			cityLinkRanges,
			cityIndex,
			sampleIndex,
			azimuthSampleCount,
			roadAlpha,
			attenuationRadians,
		});
		const cosAlpha = f32(Math.cos(alpha));
		const sinAlpha = f32(Math.sin(alpha));
		const cosAzimuth = f32(Math.cos(azimuth));
		const sinAzimuth = f32(Math.sin(azimuth));
		const horizontalLength = f32(coneLengthMeters * cosAlpha);
		const localX = f32(horizontalLength * cosAzimuth);
		const localY = f32(horizontalLength * sinAzimuth);
		const localZ = f32(coneLengthMeters * sinAlpha);

		const base = cityIndex * 16;
		const northX = cityMatrices[base] ?? 0;
		const northY = cityMatrices[base + 1] ?? 0;
		const northZ = cityMatrices[base + 2] ?? 0;
		const eastX = cityMatrices[base + 4] ?? 0;
		const eastY = cityMatrices[base + 5] ?? 0;
		const eastZ = cityMatrices[base + 6] ?? 0;
		const downX = cityMatrices[base + 8] ?? 0;
		const downY = cityMatrices[base + 9] ?? 0;
		const downZ = cityMatrices[base + 10] ?? 0;
		const summitX = cityMatrices[base + 12] ?? 0;
		const summitY = cityMatrices[base + 13] ?? 0;
		const summitZ = cityMatrices[base + 14] ?? 0;

		const offset = rayIndex * 4;
		rim[offset] = f32(f32(f32(f32(northX * localX) + f32(eastX * localY)) + f32(downX * localZ)) + summitX);
		rim[offset + 1] = f32(f32(f32(f32(northY * localX) + f32(eastY * localY)) + f32(downY * localZ)) + summitY);
		rim[offset + 2] = f32(f32(f32(f32(northZ * localX) + f32(eastZ * localY)) + f32(downZ * localZ)) + summitZ);
		rim[offset + 3] = 1;
	}

	// ── Pass B: tCone for the first rayLimit rays ─────────────────────────
	const output = new Float32Array(rayLimit * 4);
	const pairInvariantCache = new Map<number, [number, number]>();
	const readPairInvariants = (originCityIndex: number, destinationCityIndex: number): [number, number] => {
		const key = originCityIndex * cityCount + destinationCityIndex;
		const cached = pairInvariantCache.get(key);
		if (cached) {
			return cached;
		}
		const originLat = latLons[originCityIndex * 2] ?? 0;
		const originLon = latLons[originCityIndex * 2 + 1] ?? 0;
		const destinationLat = latLons[destinationCityIndex * 2] ?? 0;
		const destinationLon = latLons[destinationCityIndex * 2 + 1] ?? 0;
		const deltaLongitude = f32(destinationLon - originLon);
		const sinOriginLat = f32(Math.sin(originLat));
		const sinDestinationLat = f32(Math.sin(destinationLat));
		const cosOriginLat = f32(Math.cos(originLat));
		const cosDestinationLat = f32(Math.cos(destinationLat));
		const forwardAzimuthY = f32(f32(Math.sin(deltaLongitude)) * cosDestinationLat);
		const forwardAzimuthX = f32(
			f32(f32(cosOriginLat * f32(Math.sin(destinationLat)))
				- f32(f32(f32(sinOriginLat * cosDestinationLat)) * f32(Math.cos(deltaLongitude)))),
		);
		const forwardAzimuthRaw = f32(Math.atan2(forwardAzimuthY, forwardAzimuthX));
		const forwardAzimuth = forwardAzimuthRaw >= 0 ? forwardAzimuthRaw : f32(forwardAzimuthRaw + TWO_PI_F32);
		const reverseDeltaLongitude = f32(-deltaLongitude);
		const reverseAzimuthY = f32(f32(Math.sin(reverseDeltaLongitude)) * cosOriginLat);
		const reverseAzimuthX = f32(
			f32(f32(cosDestinationLat * f32(Math.sin(originLat)))
				- f32(f32(f32(sinDestinationLat * cosOriginLat)) * f32(Math.cos(reverseDeltaLongitude)))),
		);
		const reverseAzimuthRaw = f32(Math.atan2(reverseAzimuthY, reverseAzimuthX));
		const reverseAzimuth = reverseAzimuthRaw >= 0 ? reverseAzimuthRaw : f32(reverseAzimuthRaw + TWO_PI_F32);
		const invariants: [number, number] = [forwardAzimuth, reverseAzimuth];
		pairInvariantCache.set(key, invariants);
		return invariants;
	};

	const intersectRayTriangleDoubleSided = (
		rayOriginX: number, rayOriginY: number, rayOriginZ: number,
		rayDirectionX: number, rayDirectionY: number, rayDirectionZ: number,
		vertex0X: number, vertex0Y: number, vertex0Z: number,
		vertex1X: number, vertex1Y: number, vertex1Z: number,
		vertex2X: number, vertex2Y: number, vertex2Z: number,
		maximumDistanceMeters: number,
	): number => {
		const edge1X = f32(vertex1X - vertex0X);
		const edge1Y = f32(vertex1Y - vertex0Y);
		const edge1Z = f32(vertex1Z - vertex0Z);
		const edge2X = f32(vertex2X - vertex0X);
		const edge2Y = f32(vertex2Y - vertex0Y);
		const edge2Z = f32(vertex2Z - vertex0Z);
		const [pX, pY, pZ] = cross3(rayDirectionX, rayDirectionY, rayDirectionZ, edge2X, edge2Y, edge2Z);
		const determinant = dot3(edge1X, edge1Y, edge1Z, pX, pY, pZ);
		if (Math.abs(determinant) <= RAY_TRIANGLE_DETERMINANT_EPSILON) {
			return -1;
		}
		const inverseDeterminant = f32(1 / determinant);
		const translatedX = f32(rayOriginX - vertex0X);
		const translatedY = f32(rayOriginY - vertex0Y);
		const translatedZ = f32(rayOriginZ - vertex0Z);
		const u = f32(dot3(translatedX, translatedY, translatedZ, pX, pY, pZ) * inverseDeterminant);
		if (u < 0 || u > 1) {
			return -1;
		}
		const [qX, qY, qZ] = cross3(translatedX, translatedY, translatedZ, edge1X, edge1Y, edge1Z);
		const v = f32(dot3(rayDirectionX, rayDirectionY, rayDirectionZ, qX, qY, qZ) * inverseDeterminant);
		if (v < 0 || f32(u + v) > 1) {
			return -1;
		}
		const distanceMeters = f32(dot3(edge2X, edge2Y, edge2Z, qX, qY, qZ) * inverseDeterminant);
		if (distanceMeters > RAY_ORIGIN_EPSILON_METERS && distanceMeters <= maximumDistanceMeters) {
			return distanceMeters;
		}
		return -1;
	};

	const readCityRim = (cityIndex: number, sampleIndex: number, offset: number): number => {
		return rim[((cityIndex * azimuthSampleCount + sampleIndex) * 4) + offset] ?? 0;
	};

	const walkNeighborFaces = (
		rayOrigin: [number, number, number],
		rayDirection: [number, number, number],
		neighborSummit: [number, number, number],
		neighborIndex: number,
		startFace: number,
		direction: number,
		bestDistance: number,
		bestFace: number,
		testedCount: number,
	): NeighborWalkResult => {
		let stableSteps = 0;
		let fi = startFace;
		let outBestDistance = bestDistance;
		let outBestFace = bestFace;
		let outTestedCount = testedCount;

		let rimCurX = readCityRim(neighborIndex, fi, 0);
		let rimCurY = readCityRim(neighborIndex, fi, 1);
		let rimCurZ = readCityRim(neighborIndex, fi, 2);
		let rimNxtX = readCityRim(neighborIndex, (fi + 1) % azimuthSampleCount, 0);
		let rimNxtY = readCityRim(neighborIndex, (fi + 1) % azimuthSampleCount, 1);
		let rimNxtZ = readCityRim(neighborIndex, (fi + 1) % azimuthSampleCount, 2);

		for (let step = 0; step < azimuthSampleCount; step += 1) {
			const d = intersectRayTriangleDoubleSided(
				rayOrigin[0], rayOrigin[1], rayOrigin[2],
				rayDirection[0], rayDirection[1], rayDirection[2],
				neighborSummit[0], neighborSummit[1], neighborSummit[2],
				rimCurX, rimCurY, rimCurZ,
				rimNxtX, rimNxtY, rimNxtZ,
				outBestDistance,
			);
			outTestedCount += 1;

			if (d > 0) {
				if (d < outBestDistance) {
					outBestDistance = d;
					outBestFace = fi;
					stableSteps = 0;
				} else {
					stableSteps += 1;
				}
				if (stableSteps > stabilityLimit) {
					break;
				}
			}

			fi = safeModI32(fi + direction, azimuthSampleCount);
			if (fi === startFace) {
				break;
			}

			if (direction > 0) {
				rimCurX = rimNxtX;
				rimCurY = rimNxtY;
				rimCurZ = rimNxtZ;
				const nextFace = (fi + 1) % azimuthSampleCount;
				rimNxtX = readCityRim(neighborIndex, nextFace, 0);
				rimNxtY = readCityRim(neighborIndex, nextFace, 1);
				rimNxtZ = readCityRim(neighborIndex, nextFace, 2);
			} else {
				rimNxtX = rimCurX;
				rimNxtY = rimCurY;
				rimNxtZ = rimCurZ;
				rimCurX = readCityRim(neighborIndex, fi, 0);
				rimCurY = readCityRim(neighborIndex, fi, 1);
				rimCurZ = readCityRim(neighborIndex, fi, 2);
			}
		}

		return { bestDistance: outBestDistance, bestFace: outBestFace, testedCount: outTestedCount };
	};

	for (let rayIndex = 0; rayIndex < rayLimit; rayIndex += 1) {
		const cityIndex = Math.floor(rayIndex / azimuthSampleCount);
		const sampleIndex = rayIndex % azimuthSampleCount;
		const summitOffset = cityIndex * 3;
		const rayOrigin: [number, number, number] = [
			summits[summitOffset] ?? 0,
			summits[summitOffset + 1] ?? 0,
			summits[summitOffset + 2] ?? 0,
		];
		const rimOffset = rayIndex * 4;
		const rimPointX = rim[rimOffset] ?? 0;
		const rimPointY = rim[rimOffset + 1] ?? 0;
		const rimPointZ = rim[rimOffset + 2] ?? 0;
		const directionX = f32(rimPointX - rayOrigin[0]);
		const directionY = f32(rimPointY - rayOrigin[1]);
		const directionZ = f32(rimPointZ - rayOrigin[2]);
		const rayDirection = normalizeSafe(directionX, directionY, directionZ);
		const rawDistance = length3(directionX, directionY, directionZ);

		let bestDistance = rawDistance;
		let bestFace = UNUSED_INDEX;
		let testedCount = 0;

		const neighborStart = cityIndex * neighborLimit;
		const neighborCount = Math.min(overlapCandidateCounts[cityIndex] ?? 0, neighborLimit);

		if (algorithmMode > 0.5) {
			for (let ni = 0; ni < neighborCount; ni += 1) {
				const neighborIndex = overlapCandidates[neighborStart + ni] ?? UNUSED_INDEX;
				if (neighborIndex === UNUSED_INDEX || neighborIndex >= cityCount) {
					continue;
				}
				const neighborSummitOffset = neighborIndex * 3;
				const neighborSummit: [number, number, number] = [
					summits[neighborSummitOffset] ?? 0,
					summits[neighborSummitOffset + 1] ?? 0,
					summits[neighborSummitOffset + 2] ?? 0,
				];
				for (let fi = 0; fi < azimuthSampleCount; fi += 1) {
					const nextFace = (fi + 1) % azimuthSampleCount;
				const d = intersectRayTriangleDoubleSided(
					rayOrigin[0], rayOrigin[1], rayOrigin[2],
					rayDirection[0], rayDirection[1], rayDirection[2],
					neighborSummit[0], neighborSummit[1], neighborSummit[2],
					readCityRim(neighborIndex, fi, 0), readCityRim(neighborIndex, fi, 1), readCityRim(neighborIndex, fi, 2),
					readCityRim(neighborIndex, nextFace, 0), readCityRim(neighborIndex, nextFace, 1), readCityRim(neighborIndex, nextFace, 2),
					bestDistance,
				);
				testedCount += 1;
				if (d > 0 && d < bestDistance) {
					bestDistance = d;
					bestFace = fi;
				}
				options.debugCandidateTrace?.(rayIndex, { neighborIndex, fi, distance: d, accepted: d > 0 && d < bestDistance, depth: 0 });
				}
			}
		} else {
			const phiA = azimuths[sampleIndex] ?? 0;
			for (let ni = 0; ni < neighborCount; ni += 1) {
				const neighborIndex = overlapCandidates[neighborStart + ni] ?? UNUSED_INDEX;
				if (neighborIndex === UNUSED_INDEX || neighborIndex >= cityCount) {
					continue;
				}
				const neighborSummitOffset = neighborIndex * 3;
				const neighborSummit: [number, number, number] = [
					summits[neighborSummitOffset] ?? 0,
					summits[neighborSummitOffset + 1] ?? 0,
					summits[neighborSummitOffset + 2] ?? 0,
				];
				const [gammaAB, gammaBA] = readPairInvariants(cityIndex, neighborIndex);
				const delta = normalizeAngleDelta(f32(phiA - gammaAB));
				const phiB0 = positiveAngle(f32(gammaBA - delta));
				const startFaceI = Math.floor(f32(f32(phiB0 * f32(azimuthSampleCount)) / TWO_PI_F32));
				const startFace = safeModI32(startFaceI, azimuthSampleCount);
				const deltaToGammaBa = normalizeAngleDelta(f32(gammaBA - phiB0));
				const forwardDir = deltaToGammaBa >= 0 ? 1 : -1;

				const fwdResult = walkNeighborFaces(
					rayOrigin, rayDirection, neighborSummit,
					neighborIndex, startFace, forwardDir,
					bestDistance, bestFace, testedCount,
				);
				bestDistance = fwdResult.bestDistance;
				bestFace = fwdResult.bestFace;
				testedCount = fwdResult.testedCount;

				const backwardStart = safeModI32(startFace - forwardDir, azimuthSampleCount);
				const bwdResult = walkNeighborFaces(
					rayOrigin, rayDirection, neighborSummit,
					neighborIndex, backwardStart, -forwardDir,
					bestDistance, bestFace, testedCount,
				);
				bestDistance = bwdResult.bestDistance;
				bestFace = bwdResult.bestFace;
				testedCount = bwdResult.testedCount;
			}
		}

		output[rayIndex * 4] = rim[rimOffset] ?? 0;
		output[rayIndex * 4 + 1] = rim[rimOffset + 1] ?? 0;
		output[rayIndex * 4 + 2] = rim[rimOffset + 2] ?? 0;
		output[rayIndex * 4 + 3] = bestDistance;
	}

	return output;
}

// ── Domain-level oracle facade ───────────────────────────────────────────────

export interface FusedConesReferenceEdge {
	readonly originCityIndex: number;
	readonly destinationCityIndex: number;
	readonly transportModeCode: number;
	readonly eYearBegin?: number;
	readonly eYearEnd?: number;
}

export interface FusedConesReferenceYearlySpeeds {
	readonly maxSpeed: number;
	readonly modeSpeeds: ReadonlyMap<number, number>;
	readonly roadAlpha: number;
}

export interface FusedConesReferenceOptions {
	/** cityCount x 16, columns [north.xyz, east.xyz, down.xyz, summit.xyz] — the exact GPU buffer. */
	readonly cityMatrices: Float32Array;
	/** Per-city ordered list of the nearest cities (order preserved from static-town selection). */
	readonly neighborsByCity: ReadonlyMap<number, readonly number[]>;
	/** Dataset transport edges (all modes); only terrestrial active edges of the year are kept. */
	readonly annualEdges: readonly FusedConesReferenceEdge[];
	/** Transport mode codes considered terrestrial for cone deformation. */
	readonly terrestrialModeCodes: ReadonlySet<number>;
	readonly year: number;
	readonly yearlySpeeds: FusedConesReferenceYearlySpeeds;
	readonly coneLengthMeters: number;
	readonly attenuationRadians: number;
	readonly azimuthSampleCount: number;
}

export interface SortedCityLinks {
	readonly terrestrialLinks: Float32Array;
	readonly cityLinkRanges: Uint32Array;
}

/** Reshapes the static-town padded buffers into a Map<cityIndex, neighbor list>. */
export function buildNeighborsByCity(
	overlapCandidates: Uint32Array,
	overlapCandidateCounts: Uint32Array,
	neighborLimit: number,
): Map<number, readonly number[]> {
	const cityCount = Math.min(
		Math.floor(overlapCandidateCounts.length),
		neighborLimit > 0 ? Math.floor(overlapCandidates.length / neighborLimit) : 0,
	);
	const neighborsByCity = new Map<number, readonly number[]>();
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const count = Math.min(overlapCandidateCounts[cityIndex] ?? 0, neighborLimit);
		const neighbors: number[] = [];
		for (let index = 0; index < count; index += 1) {
			const candidate = overlapCandidates[cityIndex * neighborLimit + index] ?? UNUSED_INDEX;
			if (candidate === UNUSED_INDEX) {
				continue;
			}
			neighbors.push(candidate);
		}
		neighborsByCity.set(cityIndex, neighbors);
	}
	return neighborsByCity;
}

function edgeIsActive(edge: FusedConesReferenceEdge, year: number): boolean {
	if (edge.eYearBegin !== undefined && year < edge.eYearBegin) {
		return false;
	}
	if (edge.eYearEnd !== undefined && year > edge.eYearEnd) {
		return false;
	}
	return true;
}

interface CityLinkEntry {
	azimuth: number;
	alpha: number;
}

/** Equal azimuths keep a single link with the minimum alpha (fastest transport speed). */
function compactEqualAzimuths(links: CityLinkEntry[]): void {
	let keptCount = 0;
	for (let cursor = 0; cursor < links.length; ) {
		const entry = links[cursor] ?? { azimuth: 0, alpha: 0 };
		let minAlpha = entry.alpha;
		cursor += 1;
		while (cursor < links.length && (links[cursor]?.azimuth ?? 0) === entry.azimuth) {
			minAlpha = Math.min(minAlpha, links[cursor]?.alpha ?? 0);
			cursor += 1;
		}
		links[keptCount] = { azimuth: entry.azimuth, alpha: minAlpha };
		keptCount += 1;
	}
	links.length = keptCount;
}

/**
 * Rebuilds the annual per-city ordered (azimuth, alpha) dictionary from the
 * terrestrial active edges of the year, mirroring the production pipeline
 * (`collectAnnualTransportEdgeSamples` + `buildAnnualEdgeConeSamples` +
 * `buildAnnualSortedConeLinks`): one link per stored edge, origin -> destination
 * only, equal azimuths deduplicated keeping the fastest speed (minimum alpha),
 * edge order preserved within each city before the stable azimuth sort. The
 * speed -> alpha conversion must equal `yearlyData.modeAlphas` (same
 * `computeTransportAlpha(maxSpeed, speed)`).
 */
export function buildAnnualLinks(options: FusedConesReferenceOptions, cityCount: number): SortedCityLinks {
	const cityLinksByCity: CityLinkEntry[][] = Array.from({ length: cityCount }, () => []);

	for (const edge of options.annualEdges) {
		if (!edgeIsActive(edge, options.year)) {
			continue;
		}
		if (!options.terrestrialModeCodes.has(edge.transportModeCode)) {
			continue;
		}
		const speed = options.yearlySpeeds.modeSpeeds.get(edge.transportModeCode);
		if (speed === undefined) {
			continue;
		}
		const links = cityLinksByCity[edge.originCityIndex];
		if (!links) {
			continue;
		}
		const alpha = f32(computeTransportAlpha(options.yearlySpeeds.maxSpeed, speed));
		const forward = computePairDistanceAndAzimuthFromMatrices(options.cityMatrices, edge.originCityIndex, edge.destinationCityIndex);
		links.push({ azimuth: f32(forward.forwardAzimuthRadians), alpha });
	}

	for (const links of cityLinksByCity) {
		links.sort((left, right) => left.azimuth - right.azimuth);
		compactEqualAzimuths(links);
	}
	const totalLinkCount = cityLinksByCity.reduce((total, links) => total + links.length, 0);
	const terrestrialLinks = new Float32Array(totalLinkCount * 2);
	const cityLinkRanges = new Uint32Array(cityCount * 2);
	let cursor = 0;
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const links = cityLinksByCity[cityIndex] ?? [];
		cityLinkRanges[cityIndex * 2] = cursor;
		cityLinkRanges[cityIndex * 2 + 1] = links.length;
		for (const link of links) {
			terrestrialLinks[cursor * 2] = link.azimuth;
			terrestrialLinks[cursor * 2 + 1] = link.alpha;
			cursor += 1;
		}
	}

	return { terrestrialLinks, cityLinkRanges };
}

/**
 * Pure-f32 CPU oracle of the fused-cones GPU pipeline (test-only), fed by
 * domain-level inputs. Rebuilds the annual (azimuth, alpha) link dictionary
 * from the terrestrial edges of the selected year, converts the neighbor map
 * into the padded GPU buffers, then delegates the rim + tCone computation to
 * `computeFusedConesFromGpuBuffers` in exhaustive mode.
 *
 * Output is a Float32Array of `cityCount * azimuthSampleCount * 4`:
 * [rimX, rimY, rimZ, tCone] per (city, ray).
 */
export function computeFusedConesReference(options: FusedConesReferenceOptions): Float32Array {
	const { cityMatrices, neighborsByCity, coneLengthMeters, attenuationRadians, azimuthSampleCount, yearlySpeeds } = options;
	const cityCount = Math.min(Math.floor(cityMatrices.length / 16), neighborsByCity.size);
	if (cityCount <= 0 || azimuthSampleCount <= 0) {
		return new Float32Array(0);
	}

	const { terrestrialLinks, cityLinkRanges } = buildAnnualLinks(options, cityCount);

	let neighborLimit = 0;
	for (const neighbors of neighborsByCity.values()) {
		neighborLimit = Math.max(neighborLimit, neighbors.length);
	}
	const overlapCandidates = new Uint32Array(cityCount * Math.max(neighborLimit, 1)).fill(UNUSED_INDEX);
	const overlapCandidateCounts = new Uint32Array(cityCount);
	for (const [cityIndex, neighbors] of neighborsByCity) {
		overlapCandidateCounts[cityIndex] = neighbors.length;
		for (let index = 0; index < neighbors.length; index += 1) {
			overlapCandidates[cityIndex * neighborLimit + index] = neighbors[index] ?? UNUSED_INDEX;
		}
	}

	return computeFusedConesFromGpuBuffers({
		cityMatrices,
		cityLinks: terrestrialLinks,
		cityLinkRanges,
		overlapCandidates,
		overlapCandidateCounts,
		roadAlpha: yearlySpeeds.roadAlpha,
		coneLengthMeters,
		attenuationRadians,
		azimuthSampleCount,
		neighborLimit,
		stabilityLimit: 360,
		algorithmMode: 1,
		...(options as { debugCandidateTrace?: unknown }).debugCandidateTrace ? { debugCandidateTrace: (options as { debugCandidateTrace?: (rayIndex: number, candidate: { neighborIndex: number; fi: number; distance: number; accepted: boolean; depth: number }) => void }).debugCandidateTrace } : {},
	});
}
