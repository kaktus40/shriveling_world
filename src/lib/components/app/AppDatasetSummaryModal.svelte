<script lang="ts">
	import type { DatasetLoadSummary } from './summary';

	export let open = false;
	export let summary: DatasetLoadSummary | null = null;
	export let title = 'Dataset summary';
	export let dataTestId: string | null = null;
	export let onClose: (() => void) | null = null;
</script>

{#if open && summary}
	<div class="overlay" role="presentation" data-testid={dataTestId ?? undefined}>
		<div class="modal" role="dialog" aria-modal="true" aria-label={title}>
			<p class="eyebrow">Load complete</p>
			<h2>{title}</h2>
			<div class="grid">
				<div><span>Dataset</span><strong>{summary.datasetKey}</strong></div>
				<div><span>Cities</span><strong>{summary.cityCount}</strong></div>
				<div><span>Edges</span><strong>{summary.edgeCount}</strong></div>
				<div><span>Countries</span><strong>{summary.countryCount ?? 'n/a'}</strong></div>
				<div><span>Warnings</span><strong>{summary.warningCount}</strong></div>
				<div><span>Errors</span><strong>{summary.errorCount}</strong></div>
				<div><span>Warming</span><strong>{summary.warmingReady ? 'ready' : 'warming'}</strong></div>
			</div>
			{#if onClose}
				<div class="actions">
					<button type="button" on:click={onClose}>Continue</button>
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.overlay {
		position: fixed;
		inset: 0;
		display: grid;
		place-items: center;
		background: rgba(2, 8, 10, 0.72);
		backdrop-filter: blur(0.5rem);
		z-index: 21;
	}

	.modal {
		width: min(40rem, calc(100vw - 2rem));
		padding: 1.5rem;
		border-radius: 1rem;
		background: #091115;
		border: 1px solid rgba(138, 168, 178, 0.24);
		color: #e8f2f2;
	}

	.eyebrow {
		margin: 0 0 0.5rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 0.72rem;
		color: #88d6d2;
	}

	h2 {
		margin: 0 0 1rem;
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
		justify-content: flex-end;
		margin-top: 1rem;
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
