import { describe, expect, it } from 'vitest';
import {
	APP_DEFAULT_PROJECTION_SETTINGS,
	projectEquirectangularPoint,
	projectMercatorPoint,
	projectAppGeographicPoint,
} from '$lib/application/app';

describe('app projection', () => {
	it('changes the projected point when the active projection changes', () => {
		const longitudeRadians = (4.5 * Math.PI) / 180;
		const latitudeRadians = (52.4 * Math.PI) / 180;

		const globePoint = projectAppGeographicPoint(
			longitudeRadians,
			latitudeRadians,
			0,
			'none',
			'none',
			100,
			APP_DEFAULT_PROJECTION_SETTINGS,
			APP_DEFAULT_PROJECTION_SETTINGS,
		);
		const mercatorPoint = projectAppGeographicPoint(
			longitudeRadians,
			latitudeRadians,
			0,
			'Mercator',
			'Mercator',
			100,
			APP_DEFAULT_PROJECTION_SETTINGS,
			APP_DEFAULT_PROJECTION_SETTINGS,
		);

		expect(mercatorPoint).not.toEqual(globePoint);
		expect(mercatorPoint[1]).not.toBe(globePoint[1]);
	});

	it('keeps 2D projections aligned with the expected east-west orientation', () => {
		const settings = APP_DEFAULT_PROJECTION_SETTINGS;
		const eastLongitude = (10 * Math.PI) / 180;
		const westLongitude = (-10 * Math.PI) / 180;

		const eastEquirectangular = projectEquirectangularPoint(eastLongitude, 0, 0, settings);
		const westEquirectangular = projectEquirectangularPoint(westLongitude, 0, 0, settings);
		const eastMercator = projectMercatorPoint(eastLongitude, 0, 0, settings);
		const westMercator = projectMercatorPoint(westLongitude, 0, 0, settings);

		expect(eastEquirectangular[0]).toBeLessThan(0);
		expect(westEquirectangular[0]).toBeGreaterThan(0);
		expect(eastMercator[0]).toBeLessThan(0);
		expect(westMercator[0]).toBeGreaterThan(0);
	});
});
