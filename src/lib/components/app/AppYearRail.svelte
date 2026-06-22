<script lang="ts">
	export let yearOptions: readonly number[] = [];
	export let selectedYear = 0;
	export let loading = false;
	export let warmingYear: number | null = null;
	export let onYearChange: (value: number) => void = () => undefined;

	$: selectedIndex = Math.max(0, yearOptions.indexOf(selectedYear));
	$: selectedLabel = yearOptions[selectedIndex] ?? selectedYear ?? '—';
	$: rangeMax = Math.max(0, yearOptions.length - 1);

	function updateYear(indexValue: number): void {
		const nextYear = yearOptions[indexValue] ?? selectedYear;
		onYearChange(nextYear);
	}
</script>

<section class="year-rail" role="group" aria-label="Year control">
	<div class="header">
		<div>
			<p class="eyebrow">Time</p>
			<h2>Year</h2>
		</div>
		<div class="summary">
			<span>{selectedLabel}</span>
			{#if warmingYear !== null}
				<span class="warming" aria-live="polite">Warming {warmingYear}</span>
			{/if}
		</div>
	</div>

	<div class="rail">
		<input
			type="range"
			min="0"
			max={rangeMax}
			step="1"
			value={selectedIndex}
			disabled={loading || yearOptions.length === 0}
			on:input={(event) => updateYear(Number((event.currentTarget as HTMLInputElement).value))}
		/>
	</div>

	<div class="footer">
		<span>{yearOptions[0] ?? selectedYear ?? '—'}</span>
		<span>{yearOptions[yearOptions.length - 1] ?? selectedYear ?? '—'}</span>
	</div>
</section>

<style>
	.year-rail {
		position: fixed;
		left: 0;
		top: 0;
		right: 0;
		z-index: 4;
		padding: 0.55rem calc(var(--app-projection-rail-width, 12.25rem) + 0.75rem) 0.45rem 1rem;
		background: transparent;
		border: none;
		backdrop-filter: none;
		pointer-events: auto;
	}

	.header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		color: #e5efef;
	}

	.eyebrow {
		margin: 0 0 0.1rem;
		font-size: 0.68rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #88d6d2;
	}

	h2 {
		margin: 0;
		font-size: 0.95rem;
		letter-spacing: 0.03em;
	}

	.summary {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.1rem 0;
		border-radius: 0;
		background: transparent;
		color: #bbd2d5;
		font-size: 0.8rem;
	}

	.warming {
		padding: 0.08rem 0.32rem;
		border-radius: 0;
		background: transparent;
		color: #c9fffb;
		border: none;
		font-size: 0.72rem;
		white-space: nowrap;
	}

	.rail {
		margin-top: 0.4rem;
	}

	input[type='range'] {
		width: 100%;
		height: 1.75rem;
		margin: 0;
		accent-color: #88d6d2;
	}

	.footer {
		display: flex;
		justify-content: space-between;
		margin-top: 0.2rem;
		color: #aabdc1;
		font-size: 0.75rem;
	}
</style>
