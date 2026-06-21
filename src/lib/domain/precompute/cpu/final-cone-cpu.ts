import type { FinalConeRestrictionMode, RawConePrecompute } from '../types';
import type { BoundaryRaycastResult } from '../../geojson';
import type { ConeIntersectionOraclePrecompute, FinalConePrecompute } from '../types';
import { projectEcefPoint, type ProjectionTransition } from '$lib/shared/math';

/** Finalizes cone geometry after cone/cone clipping and optional boundary clipping. */
export function computeFinalConePrecomputeCpu(
	coneIntersections: ConeIntersectionOraclePrecompute | undefined,
	rawCones: RawConePrecompute | undefined,
	boundaryRaycast: BoundaryRaycastResult,
	earthRadiusMeters: number,
	restrictionMode: FinalConeRestrictionMode = 'country-and-cones',
	projection: ProjectionTransition = {
		start: 'none',
		end: 'none',
		percent: 0,
	},
): FinalConePrecompute {
	const cityCount = coneIntersections?.cityCount ?? rawCones?.cityCount ?? 0;
	const azimuthSampleCount = coneIntersections?.azimuthSampleCount ?? rawCones?.azimuthSampleCount ?? 0;
	if (cityCount <= 0 || azimuthSampleCount <= 0) {
		return {
			cityCount: 0,
			azimuthSampleCount: 0,
			finalConeGeometryEcef: new Float32Array(0),
		};
	}
	const rayCount = cityCount * azimuthSampleCount;
	const selectedSource = getFinalConeSource(coneIntersections, rawCones, restrictionMode);
	const finalConeGeometryEcef = new Float32Array(selectedSource);

	for (let rayIndex = 0; rayIndex < rayCount; rayIndex += 1) {
		const angularOffset = rayIndex * 4;
		if (restrictionMode === 'raw' || restrictionMode === 'cones-only') {
			projectFinalCone(finalConeGeometryEcef, angularOffset, projection);
			continue;
		}
		if (boundaryRaycast.townBoundaryAngular[angularOffset + 3] <= 0) {
			continue;
		}

		const boundaryDistanceMeters = boundaryRaycast.townBoundaryAngular[angularOffset + 2] * earthRadiusMeters;
		const ciseledDistanceMeters = Math.hypot(
			finalConeGeometryEcef[angularOffset],
			finalConeGeometryEcef[angularOffset + 1],
			finalConeGeometryEcef[angularOffset + 2],
		);
		if (boundaryDistanceMeters > 0 && boundaryDistanceMeters < ciseledDistanceMeters) {
			finalConeGeometryEcef[angularOffset] = boundaryRaycast.townBoundaryEcef[angularOffset];
			finalConeGeometryEcef[angularOffset + 1] = boundaryRaycast.townBoundaryEcef[angularOffset + 1];
			finalConeGeometryEcef[angularOffset + 2] = boundaryRaycast.townBoundaryEcef[angularOffset + 2];
			finalConeGeometryEcef[angularOffset + 3] = 1;
		}

		projectFinalCone(finalConeGeometryEcef, angularOffset, projection);
	}

	return {
		cityCount,
		azimuthSampleCount,
		finalConeGeometryEcef,
	};
}

function getFinalConeSource(
	coneIntersections: ConeIntersectionOraclePrecompute | undefined,
	rawCones: RawConePrecompute | undefined,
	restrictionMode: FinalConeRestrictionMode,
): Float32Array {
	switch (restrictionMode) {
		case 'raw':
		case 'country-only':
			return rawCones?.rawConeRimEcef ?? coneIntersections?.ciseledConeRimEcef ?? new Float32Array(0);
		case 'cones-only':
		case 'country-and-cones':
		default:
			return coneIntersections?.ciseledConeRimEcef ?? rawCones?.rawConeRimEcef ?? new Float32Array(0);
	}
}

function projectFinalCone(
	buffer: Float32Array,
	angularOffset: number,
	projection: ProjectionTransition,
): void {
	const projected = projectEcefPoint(
		buffer[angularOffset],
		buffer[angularOffset + 1],
		buffer[angularOffset + 2],
		projection,
	);
	buffer[angularOffset] = projected[0];
	buffer[angularOffset + 1] = projected[1];
	buffer[angularOffset + 2] = projected[2];
	buffer[angularOffset + 3] = 1;
}
