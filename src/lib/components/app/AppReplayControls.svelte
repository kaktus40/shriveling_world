<script lang="ts">
	import type { AppRuntimeProfile } from '$lib/application/runtime';

	export let years: readonly number[] = [];
	export let selectedYear: number | null = null;
	export let selectedProjection = 'globe';
	export let selectedProfile: AppRuntimeProfile = 'webgl2';

	export let onYearChange: ((year: number) => void) | null = null;
	export let onProjectionChange: ((projection: string) => void) | null = null;
	export let onProfileChange: ((profile: AppRuntimeProfile) => void) | null = null;

	const projectionOptions = [
		{ value: 'globe', label: 'Globe' },
		{ value: 'cartographic', label: 'Cartographic' },
	];
</script>

{#if years.length > 0}
	<section class="dock" aria-label="Replay controls">
		<div class="group">
			<label for="app-year-select">Year</label>
			<select
				id="app-year-select"
				data-testid="year-select"
				value={selectedYear ?? years[0]}
				on:change={(event) => onYearChange?.(Number((event.currentTarget as HTMLSelectElement).value))}
			>
				{#each years as year}
					<option value={year}>{year}</option>
				{/each}
			</select>
		</div>

		<div class="group">
			<label for="app-projection-select">Projection</label>
			<select
				id="app-projection-select"
				data-testid="projection-select"
				value={selectedProjection}
				on:change={(event) => onProjectionChange?.((event.currentTarget as HTMLSelectElement).value)}
			>
				{#each projectionOptions as option}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
		</div>

		<div class="group">
			<span class="label">Profile</span>
			<div class="profiles" role="group" aria-label="Compute profile">
				<button
					type="button"
					data-testid="profile-webgl2"
					aria-pressed={selectedProfile === 'webgl2'}
					on:click={() => onProfileChange?.('webgl2')}
				>
					WebGL2
				</button>
				<button
					type="button"
					data-testid="profile-webgpu"
					aria-pressed={selectedProfile === 'webgpu'}
					on:click={() => onProfileChange?.('webgpu')}
				>
					WebGPU
				</button>
			</div>
		</div>
	</section>
{/if}

<style>
	.dock {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
		gap: 0.75rem;
		padding: 1rem;
		border-radius: 1rem;
		background: rgba(8, 12, 16, 0.72);
		border: 1px solid rgba(138, 168, 178, 0.16);
	}

	.group {
		display: grid;
		gap: 0.45rem;
	}

	label,
	.label {
		font-size: 0.74rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #88d6d2;
	}

	select,
	button {
		font: inherit;
	}

	select {
		width: 100%;
		padding: 0.7rem 0.85rem;
		border-radius: 0.85rem;
		border: 1px solid rgba(138, 168, 178, 0.22);
		background: rgba(255, 255, 255, 0.04);
		color: #e8f2f2;
	}

	.profiles {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	button {
		padding: 0.7rem 0.95rem;
		border-radius: 999px;
		border: 1px solid rgba(138, 168, 178, 0.22);
		background: rgba(255, 255, 255, 0.04);
		color: #e8f2f2;
		cursor: pointer;
	}

	button[aria-pressed='true'] {
		background: rgba(136, 214, 210, 0.18);
		border-color: rgba(136, 214, 210, 0.5);
	}
</style>
