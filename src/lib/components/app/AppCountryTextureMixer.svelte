<script lang="ts">
	export let opacityPercent = 100;
	export let extrusionPercent = 100;
	export let onOpacityPercentChange: ((value: number) => void) | null = null;
	export let onExtrusionPercentChange: ((value: number) => void) | null = null;

	function clampPercent(value: number): number {
		return Math.max(0, Math.min(100, value));
	}

	function updateOpacityPercent(value: number): void {
		if (!Number.isFinite(value)) {
			return;
		}
		onOpacityPercentChange?.(clampPercent(value));
	}

	function updateExtrusionPercent(value: number): void {
		if (!Number.isFinite(value)) {
			return;
		}
		onExtrusionPercentChange?.(clampPercent(value));
	}
</script>

<section class="mixer" aria-label="Country texture mixer">
	<p class="eyebrow">Countries</p>
	<div class="slider-labels" aria-hidden="true">
		<span>Transparent</span>
		<span>Opaque</span>
	</div>
	<label class="label" for="country-texture-opacity-slider">Material opacity</label>
	<input
		id="country-texture-opacity-slider"
		data-testid="country-texture-opacity-slider"
		type="range"
		min="0"
		max="100"
		step="1"
		value={opacityPercent}
		on:input={(event) => updateOpacityPercent(Number((event.currentTarget as HTMLInputElement).value))}
	/>
	<div class="value">{opacityPercent}% visible</div>

	<label class="label" for="country-extrusion-slider">Country extrusion</label>
	<input
		id="country-extrusion-slider"
		data-testid="country-extrusion-slider"
		type="range"
		min="0"
		max="100"
		step="1"
		value={extrusionPercent}
		on:input={(event) => updateExtrusionPercent(Number((event.currentTarget as HTMLInputElement).value))}
	/>
	<div class="value">{extrusionPercent}% of the fixed limit</div>
</section>

<style>
	.mixer {
		position: fixed;
		right: 1rem;
		bottom: 1rem;
		z-index: 6;
		display: grid;
		gap: 0.45rem;
		padding: 0.85rem 0.95rem;
		border-radius: 1rem;
		background: rgba(8, 12, 16, 0.34);
		backdrop-filter: blur(0.55rem);
		border: 1px solid rgba(138, 168, 178, 0.12);
		width: min(18rem, calc(100vw - 2rem));
	}

	.eyebrow {
		margin: 0;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 0.68rem;
		color: #88d6d2;
	}

	.label,
	.value {
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #bbd2d5;
	}

	.slider-labels {
		display: flex;
		justify-content: space-between;
		font-size: 0.66rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #91aeb3;
	}

	input {
		width: 100%;
	}
</style>
