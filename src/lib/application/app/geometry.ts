import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';

/** Radius used by the Babylon globe shell in the application viewport. */
export const APP_GLOBE_RADIUS = 1.25;

/** Scale factor from ECEF meters to the app globe space. */
export const ECEF_TO_APP_SCALE = APP_GLOBE_RADIUS / EARTH_RADIUS_METERS;

/**
 * Historical country extrusion limit used by the application.
 *
 * The legacy code drove the lower country surface almost to the Earth center
 * with `intrudedHeightRatio = 0.99`, so the effective maximum extrusion was
 * `0.99 * EARTH_RADIUS_METERS`.
 */
export const APP_COUNTRY_EXTRUSION_LIMIT_METERS = EARTH_RADIUS_METERS * 0.99;

/** App-space 3D point used by cone descriptors. */
export type AppPoint3 = readonly [number, number, number];
