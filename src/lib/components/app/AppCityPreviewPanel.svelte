<script lang="ts">
	import type { PreparedDataset } from '$lib/domain/dataset';

	export let dataset: PreparedDataset | null = null;
</script>

{#if dataset}
	<section class="card" aria-label="City preview">
		<p class="eyebrow">City preview</p>
		<h2>Prepared cities</h2>
		<ul>
			{#each dataset.cities as city}
				<li>
					<strong>{city.name}</strong>
					<span>{city.code}</span>
					<em>{city.latitudeRadians.toFixed(4)}, {city.longitudeRadians.toFixed(4)}</em>
				</li>
			{/each}
		</ul>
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

	h2 {
		margin: 0;
		font-size: 1.1rem;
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

	strong {
		font-size: 1rem;
	}

	span,
	em {
		color: #b7cdd0;
		font-style: normal;
	}
</style>
