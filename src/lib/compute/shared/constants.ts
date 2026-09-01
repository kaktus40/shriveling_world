export const EARTH_RADIUS_METERS = 6_371_000;

export const MAX_CONE_LENGTH_KM = 6400;
export const MAX_CONE_LENGTH_METERS = 6_400_000;

/** WebGPU workgroup size for the pairwise azimuth/distance table kernel. */
export const PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE = 64;

/** WebGPU workgroup size for the curve control-point kernel (one edge per invocation). */
export const CURVE_CONTROL_POINTS_WEBGPU_WORKGROUP_SIZE = 64;
