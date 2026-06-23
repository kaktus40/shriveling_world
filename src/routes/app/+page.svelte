<script lang="ts">
	import { onMount } from 'svelte';
	import { createAppShellRuntime, type AppShellRuntime } from '$lib/application/app';
	import type { AppRuntimeSession } from '$lib/application/runtime';

	let shellRuntime: AppShellRuntime | null = null;
	let runtime: AppRuntimeSession | null = null;
	let runtimeReady = false;

	onMount(() => {
		let mounted = true;
		shellRuntime = createAppShellRuntime();
		runtime = shellRuntime.runtime;
		void shellRuntime.runtimeReady.finally(() => {
			if (mounted) {
				runtimeReady = true;
			}
		});
		return () => {
			mounted = false;
			void shellRuntime?.dispose();
			shellRuntime = null;
			runtime = null;
		};
	});
</script>

<svelte:head>
	<title>App</title>
	<meta
		name="description"
		content="Application shell rebuilt around fluid replay, without automatic dataset loading."
	/>
</svelte:head>

<main class="app-shell" aria-label="Application shell">
	<section class="panel">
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
			<span>{runtime?.computeSession.dirtyTickThreshold ?? 0} tick gate</span>
		</div>

		<button type="button" disabled>Load dataset</button>
	</section>
</main>

<style>
	:global(body) {
		margin: 0;
		font-family:
			Inter,
			Segoe UI,
			system-ui,
			sans-serif;
		background:
			radial-gradient(circle at top left, rgba(34, 137, 144, 0.16), transparent 24rem),
			linear-gradient(180deg, #061014 0%, #06090d 100%);
		color: #e8f2f2;
	}

	.app-shell {
		min-height: 100vh;
		display: grid;
		place-items: center;
		padding: 2rem;
	}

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
