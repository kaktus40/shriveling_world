<script lang="ts">
	import { onMount } from 'svelte';
	import { createAppShellRuntime, type AppShellRuntime } from '$lib/application/app';
	import type { AppRuntimeSession } from '$lib/application/runtime';
	import AppLandingState from '$lib/components/app/AppLandingState.svelte';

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
	<AppLandingState
		runtimeReady={runtimeReady}
		dirtyTickThreshold={runtime?.computeSession.dirtyTickThreshold ?? 0}
	/>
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
</style>
