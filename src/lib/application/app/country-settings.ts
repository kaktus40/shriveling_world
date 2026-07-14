import { writable, type Writable } from 'svelte/store';

export interface CountrySettings {
	readonly interiorPointSpacingDegrees: number;
	readonly contourMaxSegmentDegrees: number;
}

export const DEFAULT_COUNTRY_SETTINGS: CountrySettings = {
	interiorPointSpacingDegrees: 3,
	contourMaxSegmentDegrees: 5,
};

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

export function normalizeCountrySettings(settings: Partial<CountrySettings> = {}): CountrySettings {
	return {
		interiorPointSpacingDegrees: clamp(settings.interiorPointSpacingDegrees ?? DEFAULT_COUNTRY_SETTINGS.interiorPointSpacingDegrees, 0.5, 10),
		contourMaxSegmentDegrees: clamp(settings.contourMaxSegmentDegrees ?? DEFAULT_COUNTRY_SETTINGS.contourMaxSegmentDegrees, 1, 20),
	};
}

export interface CountrySettingsStore extends Writable<CountrySettings> {}

export function createCountrySettingsStore(initial: Partial<CountrySettings> = {}): CountrySettingsStore {
	const store = writable<CountrySettings>(normalizeCountrySettings(initial));
	type StoreUpdate = Parameters<Writable<CountrySettings>['update']>[0];

	return {
		subscribe: store.subscribe,
		set(value: CountrySettings): void {
			store.set(normalizeCountrySettings(value));
		},
		update(updater: StoreUpdate): void {
			store.update((current) => normalizeCountrySettings(updater(current)));
		},
	};
}

export const countrySettings = createCountrySettingsStore();
