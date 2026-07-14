import { writable, type Writable } from 'svelte/store';

export interface CitySettings {
	readonly visible: boolean;
}

export const DEFAULT_CITY_SETTINGS: CitySettings = {
	visible: true,
};

export function createCitySettingsStore(initial: Partial<CitySettings> = {}): Writable<CitySettings> {
	return writable<CitySettings>({
		visible: initial.visible ?? DEFAULT_CITY_SETTINGS.visible,
	});
}

export const citySettings = createCitySettingsStore();
