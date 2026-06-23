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
	<div class="header" data-drag-handle>
		<div>
			<p class="eyebrow">Countries</p>
			<h2>Country controls</h2>
		</div>
	</div>
	<div class="slider-labels" aria-hidden="true">
		<span>Earth map</span>
		<span>Synthetic overlay</span>
	</div>
	<label class="label" for="country-texture-opacity-slider">Synthetic texture opacity</label>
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
	<div class="value">{opacityPercent}% synthetic</div>

	<label class="label" for="country-extrusion-slider">Country extrusion depth</label>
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
		display: grid;
		gap: 0.45rem;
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
