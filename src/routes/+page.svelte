<svelte:head>
	<title>Shriveling World</title>
	<meta
		name="description"
		content="Shriveling World application shell focused on fluid app-first reconstruction."
	/>
</svelte:head>

<main class="landing">
	<section class="hero">
		<p class="eyebrow">Rebuild branch</p>
		<h1>Shriveling World</h1>
		<p>
			This branch is being rebuilt around a fluid app-first runtime. The application surface will
			be restored first, then the persistent compute and Babylon adapters will return in ordered
			lots.
		</p>
		<div class="actions">
			<a class="primary" href="/app">Open app</a>
			<a class="secondary" href="/benchmark">Open benchmark</a>
		</div>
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
		background: linear-gradient(180deg, #081114 0%, #05070a 100%);
		color: #e8f2f2;
	}

	.landing {
		min-height: 100vh;
		display: grid;
		place-items: center;
		padding: 2rem;
	}

	.hero {
		width: min(44rem, 100%);
		padding: 2rem;
		border-radius: 1.25rem;
		background: rgba(8, 12, 16, 0.82);
		border: 1px solid rgba(138, 168, 178, 0.2);
		box-shadow: 0 1.25rem 2.5rem rgba(0, 0, 0, 0.28);
	}

	.eyebrow {
		margin: 0 0 0.5rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 0.72rem;
		color: #88d6d2;
	}

	h1 {
		margin: 0 0 1rem;
		font-size: clamp(2.25rem, 6vw, 4rem);
	}

	p {
		margin: 0 0 1.5rem;
		line-height: 1.6;
		color: #b7cdd0;
	}

	.primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.8rem 1.2rem;
		border-radius: 999px;
		background: #88d6d2;
		color: #041113;
		text-decoration: none;
		font-weight: 700;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
	}

	.secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.8rem 1.2rem;
		border-radius: 999px;
		border: 1px solid rgba(136, 214, 210, 0.35);
		background: rgba(136, 214, 210, 0.08);
		color: #dff5f4;
		text-decoration: none;
		font-weight: 700;
	}
</style>
