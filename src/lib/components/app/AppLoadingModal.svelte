<script lang="ts">
	export interface AppLoadingStep {
		readonly title: string;
		readonly detail: string;
	}

	export let open = false;
	export let title = 'Loading';
	export let status = '';
	export let steps: readonly AppLoadingStep[] = [];
	export let currentStepIndex = -1;
	export let currentDetail = '';
</script>

	{#if open}
		<div class="loading-overlay" role="status" aria-live="polite" aria-label={title}>
			<section class="loading-card">
				<header class="loading-head">
					<div>
						<p class="eyebrow">Dataset loading</p>
						<h2>{title}</h2>
					</div>
					{#if status}
						<div class="status-pill">{status}</div>
					{/if}
			</header>

			{#if currentStepIndex >= 0 && steps[currentStepIndex]}
				<div class="current-step">
					<p class="current-label">Step {currentStepIndex + 1} of {steps.length}</p>
					<strong>{steps[currentStepIndex].title}</strong>
					<p>{currentDetail || steps[currentStepIndex].detail}</p>
				</div>
			{/if}

			<div class="step-grid">
				{#each steps as step, index}
					<div class:done={index < currentStepIndex} class:active={index === currentStepIndex} class="step">
						<div class="step-marker">
							{#if index < currentStepIndex}
								&#10003;
							{:else if index === currentStepIndex}
								&#9656;
							{:else}
								{index + 1}
							{/if}
						</div>
						<div class="step-body">
							<strong>{step.title}</strong>
							<span>{step.detail}</span>
						</div>
					</div>
				{/each}
			</div>
		</section>
	</div>
{/if}

<style>
	.loading-overlay {
		position: absolute;
		inset: 0;
		z-index: 8;
		display: grid;
		place-items: center;
		padding: 1rem;
		background: rgba(3, 6, 8, 0.58);
		backdrop-filter: blur(10px);
	}

	.loading-card {
		width: min(42rem, calc(100vw - 2rem));
		padding: 1rem 1.1rem 1.1rem;
		border-radius: 1.1rem;
		border: 1px solid rgba(138, 168, 178, 0.24);
		background: rgba(8, 12, 16, 0.92);
		box-shadow: 0 1.25rem 2.5rem rgba(0, 0, 0, 0.38);
		color: #e5efef;
	}

	.loading-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.9rem;
	}

	.eyebrow,
	.current-label {
		margin: 0;
		font-size: 0.72rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #88d6d2;
	}

	h2 {
		margin: 0.1rem 0 0;
		font-size: 1.2rem;
	}

	.status-pill {
		padding: 0.35rem 0.55rem;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.06);
		color: #bbd2d5;
		font-size: 0.78rem;
	}

	.current-step {
		display: grid;
		gap: 0.25rem;
		padding: 0.8rem 0.9rem;
		border-radius: 0.9rem;
		background: rgba(255, 255, 255, 0.05);
		border: 1px solid rgba(138, 168, 178, 0.14);
		margin-bottom: 0.85rem;
	}

	.current-step strong {
		font-size: 0.98rem;
	}

	.current-step p {
		margin: 0;
		color: #b7cdd0;
	}

	.step-grid {
		display: grid;
		gap: 0.55rem;
	}

	.step {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.7rem;
		align-items: start;
		padding: 0.65rem 0.7rem;
		border-radius: 0.85rem;
		background: rgba(255, 255, 255, 0.03);
		border: 1px solid rgba(138, 168, 178, 0.08);
	}

	.step.done {
		opacity: 0.8;
	}

	.step.active {
		border-color: rgba(138, 220, 214, 0.45);
		background: rgba(138, 220, 214, 0.08);
	}

	.step-marker {
		width: 1.55rem;
		height: 1.55rem;
		border-radius: 999px;
		display: grid;
		place-items: center;
		background: rgba(255, 255, 255, 0.06);
		color: #eaf7f7;
		font-size: 0.82rem;
	}

	.step.active .step-marker {
		background: rgba(138, 220, 214, 0.25);
		color: #d6fffc;
	}

	.step.done .step-marker {
		background: rgba(72, 126, 123, 0.45);
	}

	.step-body {
		display: grid;
		gap: 0.15rem;
	}

	.step-body strong {
		font-size: 0.9rem;
	}

	.step-body span {
		font-size: 0.8rem;
		color: #a9c0c4;
	}
</style>
