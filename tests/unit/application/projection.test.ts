import { describe, expect, it } from 'vitest';
import {
	APP_DEFAULT_PROJECTION_SETTINGS,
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
});
