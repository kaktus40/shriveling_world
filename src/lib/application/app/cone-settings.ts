import { writable } from 'svelte/store';

/** Precision angles for the cone generation. */
export const ANGULAR_PRECISION_OPTIONS = [1, 5, 15, 30] as const;
export type AngularPrecision = (typeof ANGULAR_PRECISION_OPTIONS)[number];

/** Four-state restriction mode that governs which geometry populates the final cone. */
export const CONE_RESTRICTION_MODES = ['raw', 'cones-only', 'country-only', 'country-and-cones'] as const;
export type ConeRestrictionMode = (typeof CONE_RESTRICTION_MODES)[number];

/** Reactive settings for the cone layer. */
export interface ConeSettings {
	angularPrecision: AngularPrecision;
	visible: boolean;
	restrictionMode: ConeRestrictionMode;
}

export const DEFAULT_CONE_SETTINGS: ConeSettings = {
	angularPrecision: 15,
	visible: false,
	restrictionMode: 'country-and-cones',
};

/** Svelte store that surfaces cone layer settings to the viewport and the IHM menu. */
export const coneSettings = writable<ConeSettings>(DEFAULT_CONE_SETTINGS);
