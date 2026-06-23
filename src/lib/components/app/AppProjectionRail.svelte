<script lang="ts">
	import {
		APP_DEFAULT_PROJECTION_SETTINGS,
		APP_PROJECTION_LABELS,
		APP_PROJECTION_MODES,
		type AppProjectionMode,
		type ProjectionSettings,
	} from '$lib/application/app';

	type ProjectionSection = 'start' | 'end';
	type ProjectionSettingKey = keyof ProjectionSettings;

	interface ProjectionField {
		readonly key: ProjectionSettingKey;
		readonly label: string;
		readonly step: number;
		/** UI-only display unit; internal settings stay in radians/meters. */
		readonly unit: 'scalar' | 'deg' | 'm';
		readonly min?: number;
	}

	const PROJECTION_FIELDS: Record<ProjectionSettingKey, ProjectionField> = {
		globeRadius: { key: 'globeRadius', label: 'Globe radius', step: 0.1, unit: 'scalar', min: 0.1 },
		referenceLongitudeRadians: { key: 'referenceLongitudeRadians', label: 'Reference longitude', step: 0.1, unit: 'deg' },
		referenceLatitudeRadians: { key: 'referenceLatitudeRadians', label: 'Reference latitude', step: 0.1, unit: 'deg' },
		referenceHeightMeters: { key: 'referenceHeightMeters', label: 'Reference height', step: 100, unit: 'm' },
		standardParallel1Radians: { key: 'standardParallel1Radians', label: 'Standard parallel 1', step: 0.1, unit: 'deg' },
		standardParallel2Radians: { key: 'standardParallel2Radians', label: 'Standard parallel 2', step: 0.1, unit: 'deg' },
		zCoefficient: { key: 'zCoefficient', label: 'Z coefficient', step: 0.1, unit: 'scalar', min: 0 },
	};

	const PROJECTION_MODE_FIELDS: Record<AppProjectionMode, readonly ProjectionField[]> = {
		none: [],
		equirectangular: [
			PROJECTION_FIELDS.referenceLongitudeRadians,
			PROJECTION_FIELDS.referenceLatitudeRadians,
			PROJECTION_FIELDS.referenceHeightMeters,
			PROJECTION_FIELDS.zCoefficient,
		],
		Mercator: [
			PROJECTION_FIELDS.referenceLongitudeRadians,
			PROJECTION_FIELDS.referenceHeightMeters,
			PROJECTION_FIELDS.zCoefficient,
		],
		Winkel: [
			PROJECTION_FIELDS.referenceLongitudeRadians,
			PROJECTION_FIELDS.referenceLatitudeRadians,
			PROJECTION_FIELDS.referenceHeightMeters,
			PROJECTION_FIELDS.zCoefficient,
		],
		Eckert: [
			PROJECTION_FIELDS.referenceLongitudeRadians,
			PROJECTION_FIELDS.referenceHeightMeters,
			PROJECTION_FIELDS.zCoefficient,
		],
		vanDerGrinten: [
			PROJECTION_FIELDS.referenceLongitudeRadians,
			PROJECTION_FIELDS.referenceHeightMeters,
			PROJECTION_FIELDS.zCoefficient,
		],
		conicEquidistant: [
			PROJECTION_FIELDS.referenceLongitudeRadians,
			PROJECTION_FIELDS.referenceLatitudeRadians,
			PROJECTION_FIELDS.referenceHeightMeters,
			PROJECTION_FIELDS.standardParallel1Radians,
			PROJECTION_FIELDS.standardParallel2Radians,
			PROJECTION_FIELDS.zCoefficient,
		],
	};

	export let projectionStart: AppProjectionMode = 'none';
	export let projectionEnd: AppProjectionMode = 'none';
	export let projectionPercent = 100;
	export let projectionStartSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	export let projectionEndSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	export let loading = false;
	export let floating = true;
	export let onProjectionStartChange: ((value: AppProjectionMode) => void) | null = null;
	export let onProjectionEndChange: ((value: AppProjectionMode) => void) | null = null;
	export let onProjectionPercentChange: ((value: number) => void) | null = null;
	export let onProjectionStartSettingsChange: ((value: ProjectionSettings) => void) | null = null;
	export let onProjectionEndSettingsChange: ((value: ProjectionSettings) => void) | null = null;

	function updatePercent(value: number): void {
		// The slider is visually inverted in the UI, so the stored percentage
		// remains the projection mix ratio expected by the render pipeline.
		onProjectionPercentChange?.(Math.max(0, Math.min(100, 100 - value)));
	}

	function projectionSliderValue(): number {
		return 100 - projectionPercent;
	}

	function readProjectionSetting(settings: ProjectionSettings, field: ProjectionField): number {
		const value = settings[field.key];
		return field.unit === 'deg' ? (value * 180) / Math.PI : value;
	}

	function writeProjectionSetting(section: ProjectionSection, field: ProjectionField, value: number): void {
		if (!Number.isFinite(value)) {
			return;
		}
		const nextValue = field.unit === 'deg' ? (value * Math.PI) / 180 : value;
		const source = section === 'start' ? projectionStartSettings : projectionEndSettings;
		const nextSettings = { ...source, [field.key]: nextValue } as ProjectionSettings;
		if (section === 'start') {
			onProjectionStartSettingsChange?.(nextSettings);
		} else {
			onProjectionEndSettingsChange?.(nextSettings);
		}
	}

	function projectionParameterSummary(mode: AppProjectionMode): string {
		switch (mode) {
			case 'none':
				return '3D globe mode with the shared radius contract.';
			case 'Mercator':
				return 'Uses the reference meridian and Z scaling.';
			case 'conicEquidistant':
				return 'Uses the two standard parallels and the reference origin.';
			default:
				return 'Uses the shared reference origin, height and Z scaling.';
		}
	}

	function visibleProjectionFields(mode: AppProjectionMode): readonly ProjectionField[] {
		return PROJECTION_MODE_FIELDS[mode];
	}
</script>

<section
	class:projection-rail={floating}
	class:projection-panel={!floating}
	role="group"
	aria-label="Projection control"
	data-testid="projection-rail"
>
	<div class="head">
		<p class="eyebrow">Display</p>
		<h2>Projection</h2>
	</div>

	<div class="block">
		<div class="block-header">
			<span>Start</span>
			<select
				data-testid="projection-start-select"
				value={projectionStart}
				disabled={loading}
				on:change={(event) =>
					onProjectionStartChange?.((event.currentTarget as HTMLSelectElement).value as AppProjectionMode)}
			>
				{#each APP_PROJECTION_MODES as mode}
					<option value={mode}>{APP_PROJECTION_LABELS[mode]}</option>
				{/each}
			</select>
		</div>
		{#if projectionStart !== 'none'}
			<p class="hint">{projectionParameterSummary(projectionStart)}</p>
			<div class="settings-grid">
				{#each visibleProjectionFields(projectionStart) as field}
					<label class="setting">
						<span>{field.label}</span>
						<input
							data-testid={`projection-start-setting-${field.key}`}
							type="number"
							step={field.step}
							min={field.min}
							value={readProjectionSetting(projectionStartSettings, field)}
							disabled={loading}
							on:input={(event) =>
								writeProjectionSetting('start', field, Number((event.currentTarget as HTMLInputElement).value))}
						/>
					</label>
				{/each}
			</div>
		{/if}
	</div>

	<div class="slider">
		<input
			data-testid="projection-percent-slider"
			type="range"
			min="0"
			max="100"
			step="1"
			value={projectionSliderValue()}
			disabled={loading}
			on:input={(event) => updatePercent(Number((event.currentTarget as HTMLInputElement).value))}
		/>
		<div class="percent">{projectionPercent}%</div>
	</div>

	<div class="block">
		<div class="block-header">
			<span>End</span>
			<select
				data-testid="projection-end-select"
				value={projectionEnd}
				disabled={loading}
				on:change={(event) =>
					onProjectionEndChange?.((event.currentTarget as HTMLSelectElement).value as AppProjectionMode)}
			>
				{#each APP_PROJECTION_MODES as mode}
					<option value={mode}>{APP_PROJECTION_LABELS[mode]}</option>
				{/each}
			</select>
		</div>
		{#if projectionEnd !== 'none'}
			<p class="hint">{projectionParameterSummary(projectionEnd)}</p>
			<div class="settings-grid">
				{#each visibleProjectionFields(projectionEnd) as field}
					<label class="setting">
						<span>{field.label}</span>
						<input
							data-testid={`projection-end-setting-${field.key}`}
							type="number"
							step={field.step}
							min={field.min}
							value={readProjectionSetting(projectionEndSettings, field)}
							disabled={loading}
							on:input={(event) =>
								writeProjectionSetting('end', field, Number((event.currentTarget as HTMLInputElement).value))}
						/>
					</label>
				{/each}
			</div>
		{/if}
	</div>
</section>

<style>
	.projection-rail {
		position: fixed;
		right: 0;
		top: var(--app-year-rail-height, 4.75rem);
		z-index: 4;
		height: calc(100vh - var(--app-year-rail-height, 4.75rem));
		width: var(--app-projection-rail-width, 16.5rem);
		padding: 0.75rem 0.75rem 0.85rem 0.9rem;
		display: grid;
		grid-template-rows: auto auto auto;
		align-items: start;
		gap: 0.75rem;
		background: transparent;
		border: none;
		backdrop-filter: none;
		pointer-events: auto;
		overflow: hidden auto;
	}

	.projection-panel {
		position: static;
		width: min(100%, 18rem);
		height: auto;
		padding: 0.15rem;
		display: grid;
		grid-template-rows: auto auto auto;
		gap: 0.75rem;
		background: transparent;
		border: 0;
		backdrop-filter: none;
		overflow: visible;
	}

	.head {
		display: grid;
		gap: 0.15rem;
		color: #e5efef;
	}

	.eyebrow {
		margin: 0;
		font-size: 0.68rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #88d6d2;
	}

	h2 {
		margin: 0;
		font-size: 0.92rem;
		letter-spacing: 0.03em;
	}

	.block {
		display: grid;
		gap: 0.45rem;
	}

	.block-header {
		display: grid;
		gap: 0.3rem;
	}

	.block-header > span,
	.setting span,
	.percent,
	.hint {
		color: #bbd2d5;
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.hint {
		margin: 0;
		text-transform: none;
		letter-spacing: 0.02em;
		color: #8fbabb;
	}

	select,
	input[type='number'] {
		width: 100%;
		padding: 0.42rem 0.48rem;
		border-radius: 0.6rem;
		border: 1px solid rgba(138, 168, 178, 0.2);
		background: rgba(10, 16, 21, 0.7);
		color: #eef6f6;
		font: inherit;
		font-size: 0.76rem;
	}

	.settings-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.4rem 0.5rem;
	}

	.setting {
		display: grid;
		gap: 0.18rem;
	}

	.slider {
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 0.45rem;
		padding: 0.25rem 0;
	}

	input[type='range'] {
		width: 1.5rem;
		height: min(28rem, calc(100vh - var(--app-year-rail-height, 4.75rem) - 10rem));
		min-height: 12rem;
		writing-mode: vertical-lr;
		direction: rtl;
		accent-color: #d78d48;
	}

	.percent {
		margin-top: 0.25rem;
	}
</style>
