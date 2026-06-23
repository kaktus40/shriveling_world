<script lang="ts">
	import type { LoadingStep } from './loading';

	export let open = false;
	export let steps: readonly LoadingStep[] = [];
	export let title = 'Loading dataset';
	export let dataTestId: string | null = null;

	$: activeStep = steps.find((step) => step.state === 'active') ?? null;
</script>

{#if open}
	<div class="overlay" role="presentation" data-testid={dataTestId ?? undefined}>
		<div class="modal" role="dialog" aria-modal="true" aria-label={title}>
			<p class="eyebrow">Dataset load</p>
			<h2>{title}</h2>
			{#if activeStep}
				<p class="current">Current action: {activeStep.label}</p>
			{/if}
			<ul>
				{#each steps as step}
					<li data-state={step.state}>
						<strong>{step.label}</strong>
						<span>{step.detail}</span>
					</li>
				{/each}
			</ul>
		</div>
	</div>
{/if}

<style>
	.overlay {
		position: fixed;
		inset: 0;
		display: grid;
		place-items: center;
		background: rgba(2, 8, 10, 0.68);
		backdrop-filter: blur(0.5rem);
		z-index: 20;
	}

	.modal {
		width: min(38rem, calc(100vw - 2rem));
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

	.current {
		margin: 0 0 1rem;
		color: #d4e7e8;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.75rem;
	}

	li {
		padding: 0.85rem 1rem;
		border-radius: 0.85rem;
		background: rgba(255, 255, 255, 0.04);
		display: grid;
		gap: 0.2rem;
	}

	li[data-state='done'] {
		border-left: 0.35rem solid #66d19d;
	}

	li[data-state='active'] {
		border-left: 0.35rem solid #88d6d2;
	}

	li[data-state='pending'] {
		opacity: 0.7;
	}

	strong {
		font-size: 0.98rem;
	}

	span {
		color: #b7cdd0;
		line-height: 1.45;
	}
</style>
