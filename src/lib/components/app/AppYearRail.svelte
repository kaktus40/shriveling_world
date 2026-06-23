<script lang="ts">
	export let yearOptions: readonly number[] = [];
	export let selectedYear: number | null = null;
	export let loading = false;
	export let warmingYear: number | null = null;
	export let onYearChange: ((value: number) => void) | null = null;

	$: selectedIndex = Math.max(0, yearOptions.indexOf(selectedYear ?? yearOptions[0] ?? 0));
	$: selectedLabel = yearOptions[selectedIndex] ?? selectedYear ?? '—';
	$: rangeMax = Math.max(0, yearOptions.length - 1);

	function updateYear(indexValue: number): void {
		const nextYear = yearOptions[indexValue] ?? selectedYear;
		if (nextYear !== undefined) {
			onYearChange?.(nextYear);
		}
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
		left: 1rem;
		top: 0.55rem;
		right: 1rem;
		z-index: 4;
		padding: 0.55rem 0.8rem 0.45rem;
		background: rgba(8, 12, 16, 0.34);
		backdrop-filter: blur(0.55rem);
		border: 1px solid rgba(138, 168, 178, 0.12);
		border-radius: 1rem;
		display: grid;
		gap: 0.45rem;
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
		color: #bbd2d5;
		font-size: 0.8rem;
		flex-wrap: wrap;
		justify-content: flex-end;
	}

	.warming {
		padding: 0.08rem 0.32rem;
		color: #c9fffb;
		font-size: 0.72rem;
		white-space: nowrap;
	}

	.rail {
		margin-top: 0.15rem;
	}

	input[type='range'] {
		width: 100%;
		height: 1.5rem;
		margin: 0;
		accent-color: #88d6d2;
	}

	.footer {
		display: flex;
		justify-content: space-between;
		color: #aabdc1;
		font-size: 0.75rem;
	}
</style>
