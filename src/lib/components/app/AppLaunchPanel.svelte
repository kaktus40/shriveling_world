<script lang="ts">
	import type { AppDatasetKey } from '$lib/application/app';
	import type { AppRuntimeProfile } from '$lib/application/runtime';

	interface LaunchDatasetOption {
		readonly key: AppDatasetKey;
		readonly label: string;
	}

	interface LaunchProfileOption {
		readonly key: AppRuntimeProfile;
		readonly label: string;
	}

	export let datasetOptions: readonly LaunchDatasetOption[] = [];
	export let profileOptions: readonly LaunchProfileOption[] = [];
	export let selectedDatasetKey: AppDatasetKey;
	export let selectedProfile: AppRuntimeProfile;
	export let loading = false;
	export let loadedDatasetKey: string | null = null;
	export let onDatasetSelect: (datasetKey: AppDatasetKey) => void;
	export let onProfileSelect: (profile: AppRuntimeProfile) => void;
	export let onLaunch: () => void;
</script>

<section class="launch" aria-label="Dataset launch form">
	<div class="headline">
		<p class="eyebrow">Launch</p>
		<h2>{loadedDatasetKey ? 'Reload dataset' : 'Load dataset'}</h2>
		<p class="hint">Pick dataset and profile, then validate.</p>
	</div>

	<div class="field compact">
		<span class="label">Dataset</span>
		<div class="choices" role="group" aria-label="Dataset selection">
			{#each datasetOptions as option}
				<button
					type="button"
					class:active={selectedDatasetKey === option.key}
					onclick={() => onDatasetSelect(option.key)}
				>
					{option.label}
				</button>
			{/each}
		</div>
	</div>

	<div class="field compact">
		<span class="label">Profile</span>
		<div class="choices profiles" role="group" aria-label="Compute profile selection">
			{#each profileOptions as option}
				<button
					type="button"
					class:active={selectedProfile === option.key}
					onclick={() => onProfileSelect(option.key)}
				>
					{option.label}
				</button>
			{/each}
		</div>
	</div>

	<div class="actions">
		<button type="button" class="primary" onclick={onLaunch} disabled={loading}>
			{loadedDatasetKey ? `Reload ${loadedDatasetKey}` : 'Validate'}
		</button>
		{#if loadedDatasetKey}
			<p class="status">Current dataset: {loadedDatasetKey}</p>
		{/if}
	</div>
</section>

<style>
	.launch {
		position: fixed;
		z-index: 6;
		top: 1rem;
		left: 1rem;
		width: min(16.5rem, calc(100vw - 2rem));
		padding: 0.7rem 0.75rem 0.8rem;
		border-radius: 0.9rem;
		background: rgba(8, 12, 16, 0.58);
		border: 1px solid rgba(138, 168, 178, 0.11);
		backdrop-filter: blur(0.55rem);
		box-shadow: 0 0.7rem 1.4rem rgba(0, 0, 0, 0.18);
		display: grid;
		gap: 0.55rem;
	}

	.headline {
		display: grid;
		gap: 0.22rem;
	}

	.eyebrow,
	.label {
		margin: 0;
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: 0.68rem;
		color: #93c7c4;
	}

	h2 {
		margin: 0;
		font-size: 0.96rem;
	}

	.hint {
		margin: 0;
		color: #b7cdd0;
		line-height: 1.35;
		font-size: 0.8rem;
	}

	.field {
		display: grid;
		gap: 0.28rem;
	}

	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 0.28rem;
	}

	.choices button {
		border: 1px solid rgba(138, 168, 178, 0.16);
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.04);
		color: #d7ecec;
		font: inherit;
		padding: 0.3rem 0.55rem;
		font-size: 0.76rem;
		cursor: pointer;
	}

	.choices button.active {
		border-color: rgba(136, 214, 210, 0.55);
		background: rgba(136, 214, 210, 0.16);
	}

	.profiles button {
		min-width: 5.4rem;
	}

	.actions {
		display: grid;
		gap: 0.28rem;
	}

	.primary {
		border: 0;
		border-radius: 999px;
		padding: 0.55rem 0.85rem;
		background: linear-gradient(135deg, #88d6d2, #65c39a);
		color: #041113;
		font: inherit;
		font-weight: 700;
		font-size: 0.82rem;
		cursor: pointer;
	}

	.primary:disabled {
		opacity: 0.6;
		cursor: wait;
	}

	.status {
		color: #d4e7e8;
		font-size: 0.74rem;
	}
</style>
