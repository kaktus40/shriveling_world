import { writable } from 'svelte/store';

export interface CurveSettings {
	visible: boolean;
	pointsPerCurve: number;
	tubeRadius: number;
	opacity: number;
	color: readonly [number, number, number];
}

export const DEFAULT_CURVE_SETTINGS: CurveSettings = {
	visible: true,
	pointsPerCurve: 50,
	tubeRadius: 0.008,
	opacity: 0.3,
	color: [0.063, 0, 1],
};

export const curveSettings = writable<CurveSettings>(DEFAULT_CURVE_SETTINGS);
