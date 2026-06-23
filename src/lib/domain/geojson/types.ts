import type GeoJSON from 'geojson';

/** Geographic point stored in radians. */
export type LonLatRadians = readonly [number, number];

/** Contour extracted from a GeoJSON feature. */
export interface CountryContour {
	readonly featureIndex: number;
	readonly contourIndex: number;
	readonly properties: GeoJSON.GeoJsonProperties;
	readonly ring: readonly LonLatRadians[];
}

/** Render-ready country geometry consumed by the Babylon adapter. */
export interface CountryRenderPreGeometry {
	readonly sourceFeatureId: number;
	readonly sourceContourId: number;
	readonly vertices: Float32Array;
	readonly uvs: Float32Array;
	readonly indexes: Uint32Array;
	readonly bottomVertexCount: number;
	readonly extruded: {
		readonly begin: number;
		readonly end: number;
	};
}

/** Diagnostics emitted while preparing GeoJSON country meshes. */
export interface BoundaryDiagnostic {
	readonly severity: 'warning' | 'error';
	readonly code: string;
	readonly featureIndex?: number;
	readonly contourIndex?: number;
}

/** Options controlling the country mesh precompute. */
export interface BoundaryPrecomputeOptions {
	readonly contourMaxSegmentRadians: number;
	readonly interiorPointSpacingRadians: number;
	readonly azimuthSampleCount: number;
	readonly countryExtrusionHeightMeters: number;
}

/** Result of the GeoJSON boundary precompute chain. */
export interface BoundaryPrecompute {
	readonly contours: readonly CountryContour[];
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly countryContourBuffer: Float32Array;
	readonly countryContourNVectorBuffer: Float32Array;
	readonly countryContourOffsets: Int32Array;
	readonly countryContourSizes: Int32Array;
	readonly cityContourIndexes: Int32Array;
	readonly townCountryIndexes: Int32Array;
	readonly townCountryAssociations: readonly {
		readonly cityId: number;
		readonly cityCode: string;
		readonly countryContourId: number;
	}[];
	readonly azimuthSampleCount: number;
	readonly diagnostics: readonly BoundaryDiagnostic[];
}
