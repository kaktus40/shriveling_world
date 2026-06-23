<script lang="ts">
	export let runtimeReady = false;
	export let dirtyTickThreshold = 0;
	export let datasetKey: string | null = null;
	export let activeYear: number | null = null;
	export let activeProjection: string | null = null;
	export let activeProfile: string | null = null;
</script>

<section class="panel" aria-label="Application landing state">
	<p class="eyebrow">Application</p>
	<h1>Ready for the first dataset</h1>
	<p class="lead">
		This shell is intentionally minimal. The compute session is already persistent; the next
		lots will attach dataset loading, Babylon adapters, and replay boundaries to it.
	</p>

	<div class="state">
		<span>No dataset loaded</span>
		<span>No automatic replay</span>
		<span>Fluidity baseline only</span>
		<span>{runtimeReady ? 'Runtime warm' : 'Runtime warming'}</span>
		<span>{dirtyTickThreshold} tick gate</span>
		{#if datasetKey}
			<span>Dataset: {datasetKey}</span>
		{/if}
		{#if activeYear !== null}
			<span>Year: {activeYear}</span>
		{/if}
		{#if activeProjection}
			<span>Projection: {activeProjection}</span>
		{/if}
		{#if activeProfile}
			<span>Profile: {activeProfile}</span>
		{/if}
	</div>

	<button type="button" disabled>Load dataset</button>
</section>

<style>
	.panel {
		width: min(48rem, 100%);
		padding: 2rem;
		border-radius: 1.25rem;
		background: rgba(8, 12, 16, 0.84);
		border: 1px solid rgba(138, 168, 178, 0.2);
		box-shadow: 0 1.25rem 2.5rem rgba(0, 0, 0, 0.3);
		display: grid;
		gap: 1rem;
	}

	.eyebrow {
		margin: 0;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 0.72rem;
		color: #88d6d2;
	}

	h1 {
		margin: 0;
		font-size: clamp(2rem, 5vw, 3.4rem);
	}

	.lead {
		margin: 0;
		max-width: 38rem;
		line-height: 1.6;
		color: #b7cdd0;
	}

	.state {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.state span {
		padding: 0.45rem 0.75rem;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.06);
		color: #d4e7e8;
	}

	button {
		width: fit-content;
		padding: 0.8rem 1.2rem;
		border: 0;
		border-radius: 999px;
		background: rgba(136, 214, 210, 0.18);
		color: #8fb4b9;
		font: inherit;
		cursor: not-allowed;
	}
</style>
