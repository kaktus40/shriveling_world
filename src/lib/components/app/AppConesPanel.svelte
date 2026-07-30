<script lang="ts">
	import { coneSettings, ANGULAR_PRECISION_OPTIONS, CONE_RESTRICTION_MODES } from '$lib/application/app/cone-settings';
	import { MAX_CONE_LENGTH_KM } from '$lib/compute/shared/constants';
	import { APP_GLOBE_RADIUS } from '$lib/application/app/geometry';
	import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
	import { citySettings } from '$lib/application/app/city-settings';

	const DEFAULT_USER_SCALE = APP_GLOBE_RADIUS / EARTH_RADIUS_METERS;

	function toggleVisibility(): void {
		coneSettings.update((s) => ({ ...s, visible: !s.visible }));
	}

	function toggleCityVisibility(): void {
		citySettings.update((s) => ({ ...s, visible: !s.visible }));
	}

	function setAngularPrecision(value: number): void {
		coneSettings.update((s) => ({ ...s, angularPrecision: value as 1 | 5 | 15 | 30 }));
	}

	function setSectorCount(value: number): void {
		coneSettings.update((s) => ({ ...s, sectorCount: Math.max(3, Math.min(36, Math.round(value))) }));
	}

	function setRestrictionMode(value: string): void {
		coneSettings.update((s) => ({ ...s, restrictionMode: value as 'raw' | 'cones-only' | 'country-only' | 'country-and-cones' }));
	}

	function setConeLengthKm(value: number): void {
		coneSettings.update((s) => ({ ...s, coneLengthKm: Math.max(50, Math.min(MAX_CONE_LENGTH_KM, value)) }));
	}

	function setUserScaleMultiplier(value: number): void {
		const multiplier = Math.max(0.5, Math.min(2, value));
		coneSettings.update((s) => ({ ...s, userScale: DEFAULT_USER_SCALE * multiplier }));
	}

	let userScaleMultiplier = 1;
	$: userScaleMultiplier = $coneSettings.userScale / DEFAULT_USER_SCALE;
</script>

<section class="cones-panel" aria-label="Cone settings">
	<div class="header" data-drag-handle>
		<div>
			<p class="eyebrow">Cones</p>
			<h2>Cone settings</h2>
		</div>
	</div>

	<div class="field toggle-field">
		<span class="label">Cone visibility</span>
		<button
			type="button"
			class="pill"
			class:active={$coneSettings.visible}
			aria-pressed={$coneSettings.visible ? 'true' : 'false'}
			data-testid="cone-visibility-toggle"
			onclick={toggleVisibility}
		>
			{$coneSettings.visible ? 'Visible' : 'Hidden'}
		</button>
	</div>

	<div class="field toggle-field">
		<span class="label">City visibility</span>
		<button
			type="button"
			class="pill"
			class:active={$citySettings.visible}
			aria-pressed={$citySettings.visible ? 'true' : 'false'}
			data-testid="city-visibility-toggle"
			onclick={toggleCityVisibility}
		>
			{$citySettings.visible ? 'Visible' : 'Hidden'}
		</button>
	</div>

	<div class="field">
		<span class="label">Angular precision</span>
		<p class="hint">Angle used for cone ray generation; smaller values produce finer cones.</p>
		<select
			data-testid="cone-angular-precision"
			value={$coneSettings.angularPrecision}
			onchange={(e) => setAngularPrecision(Number((e.currentTarget as HTMLSelectElement).value))}
		>
			{#each ANGULAR_PRECISION_OPTIONS as precision}
				<option value={precision}>{precision}°</option>
			{/each}
		</select>
	</div>

	<div class="field">
		<span class="label">Restriction mode</span>
		<p class="hint">Governs which geometry populates the final cone mesh.</p>
		<select
			data-testid="cone-restriction-mode"
			value={$coneSettings.restrictionMode}
			onchange={(e) => setRestrictionMode((e.currentTarget as HTMLSelectElement).value)}
		>
			{#each CONE_RESTRICTION_MODES as mode}
				<option value={mode}>{mode}</option>
			{/each}
		</select>
	</div>

	<div class="field">
		<span class="label">Sector count: {$coneSettings.sectorCount}</span>
		<p class="hint">Controls the spiral neighbor topology. Changing it rebuilds static-town neighbors.</p>
		<input
			type="range"
			min="3"
			max="36"
			step="1"
			data-testid="cone-sector-count-slider"
			value={$coneSettings.sectorCount}
			oninput={(e) => setSectorCount(Number((e.currentTarget as HTMLInputElement).value))}
		/>
	</div>

	<div class="field">
		<span class="label">Max ray length: {$coneSettings.coneLengthKm} km</span>
		<p class="hint">Maximum length of each cone ray. Longer rays produce more distant terrain intersections.</p>
		<input
			type="range"
			min="50"
			max={MAX_CONE_LENGTH_KM}
			step="10"
			data-testid="cone-length-slider"
			value={$coneSettings.coneLengthKm}
			oninput={(e) => setConeLengthKm(Number((e.currentTarget as HTMLInputElement).value))}
		/>
	</div>

	<div class="field">
		<span class="label">User scale: {userScaleMultiplier.toFixed(2)}x</span>
		<p class="hint">Final scale applied after the projection mix. This multiplies the default globe-to-app scale.</p>
		<input
			type="range"
			min="0.5"
			max="2"
			step="0.05"
			data-testid="cone-user-scale-slider"
			value={userScaleMultiplier}
			oninput={(e) => setUserScaleMultiplier(Number((e.currentTarget as HTMLInputElement).value))}
		/>
	</div>
</section>

<style>
	.cones-panel {
		display: grid;
		gap: 0.55rem;
	}

	.header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		cursor: grab;
		user-select: none;
		touch-action: none;
	}

	.eyebrow {
		margin: 0;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 0.68rem;
		color: #88d6d2;
	}

	h2 {
		margin: 0;
		font-size: 0.96rem;
	}

	.field {
		display: grid;
		gap: 0.28rem;
	}

	.label {
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #bbd2d5;
	}

	.hint {
		margin: 0;
		color: #8fbabb;
		font-size: 0.72rem;
		line-height: 1.35;
	}

	.pill {
		border: 1px solid rgba(138, 168, 178, 0.16);
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.04);
		color: #d7ecec;
		font: inherit;
		padding: 0.3rem 0.55rem;
		font-size: 0.76rem;
		cursor: pointer;
		justify-self: start;
	}

	.pill.active {
		border-color: rgba(136, 214, 210, 0.55);
		background: rgba(136, 214, 210, 0.16);
	}

	select {
		width: 100%;
		padding: 0.42rem 0.48rem;
		border-radius: 0.6rem;
		border: 1px solid rgba(138, 168, 178, 0.2);
		background: rgba(10, 16, 21, 0.7);
		color: #eef6f6;
		font: inherit;
		font-size: 0.76rem;
	}

	.toggle-field {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}
</style>
