<script lang="ts">
	import type { DatasetLoadSummary } from './summary';

	export let summary: DatasetLoadSummary | null = null;
	export let onShowDetails: (() => void) | null = null;
	export let onReload: (() => void) | null = null;
</script>

{#if summary}
	<section class="card" aria-label="Loaded dataset status">
		<p class="eyebrow">Dataset ready</p>
		<div class="grid">
			<div><span>Dataset</span><strong>{summary.datasetKey}</strong></div>
			<div><span>Cities</span><strong>{summary.cityCount}</strong></div>
			<div><span>Edges</span><strong>{summary.edgeCount}</strong></div>
			<div><span>Countries</span><strong>{summary.countryCount ?? 'n/a'}</strong></div>
			<div><span>Warnings</span><strong>{summary.warningCount}</strong></div>
			<div><span>Errors</span><strong>{summary.errorCount}</strong></div>
			<div><span>Warming</span><strong>{summary.warmingReady ? 'ready' : 'warming'}</strong></div>
		</div>
		<div class="actions">
			{#if onShowDetails}
				<button type="button" on:click={onShowDetails}>Show load summary</button>
			{/if}
			{#if onReload}
				<button type="button" on:click={onReload}>Reload dataset</button>
			{/if}
		</div>
	</section>
{/if}

<style>
	.card {
		width: min(48rem, 100%);
		padding: 1.25rem 1.5rem;
		border-radius: 1rem;
		background: rgba(8, 12, 16, 0.72);
		border: 1px solid rgba(138, 168, 178, 0.16);
		box-shadow: 0 1rem 2rem rgba(0, 0, 0, 0.24);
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

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: 0.75rem;
	}

	.grid div {
		padding: 0.85rem 1rem;
		border-radius: 0.85rem;
		background: rgba(255, 255, 255, 0.04);
		display: grid;
		gap: 0.2rem;
	}

	span {
		color: #b7cdd0;
		font-size: 0.84rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	strong {
		font-size: 1.05rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		justify-content: flex-end;
	}

	button {
		padding: 0.75rem 1rem;
		border: 0;
		border-radius: 999px;
		background: rgba(136, 214, 210, 0.18);
		color: #d7ecec;
		font: inherit;
		cursor: pointer;
	}
</style>
