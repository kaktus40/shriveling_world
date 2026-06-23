<script lang="ts">
	import type { LoadingIssue, LoadingIssueGroup, LoadingStep } from './loading';

	export let open = false;
	export let steps: readonly LoadingStep[] = [];
	export let issues: readonly LoadingIssue[] = [];
	export let issueGroups: readonly LoadingIssueGroup[] = [];
	export let title = 'Loading dataset';
	export let dataTestId: string | null = null;

	$: activeStep = steps.find((step) => step.state === 'active') ?? null;
	$: warningCount = issues.filter((issue) => issue.level === 'warning').length;
	$: errorCount = issues.filter((issue) => issue.level === 'error').length;
	let severityFilter: 'all' | 'warning' | 'error' = 'all';
	$: filteredIssueGroups =
		severityFilter === 'all'
			? issueGroups
			: issueGroups
					.map((group) => ({
						...group,
						items: group.items.filter((issue) => issue.level === severityFilter),
					}))
					.filter((group) => group.items.length > 0);
</script>

{#if open}
	<div class="overlay" role="presentation" data-testid={dataTestId ?? undefined}>
		<div class="modal" role="dialog" aria-modal="true" aria-label={title}>
			<p class="eyebrow">Dataset load</p>
			<h2>{title}</h2>
			{#if activeStep}
				<p class="current">Current action: {activeStep.label}</p>
			{/if}
			<div class="counts" aria-label="Loading diagnostics count">
				<span class="count done">{steps.filter((step) => step.state === 'done').length} passed</span>
				<span class="count warning">{warningCount} warnings</span>
				<span class="count error">{errorCount} errors</span>
			</div>
			<div class="severity-filter" role="tablist" aria-label="Filter diagnostics by severity">
				<button
					type="button"
					role="tab"
					class:active={severityFilter === 'all'}
					aria-selected={severityFilter === 'all'}
					onclick={() => (severityFilter = 'all')}
				>
					All
				</button>
				<button
					type="button"
					role="tab"
					class:active={severityFilter === 'warning'}
					aria-selected={severityFilter === 'warning'}
					onclick={() => (severityFilter = 'warning')}
				>
					Warnings
				</button>
				<button
					type="button"
					role="tab"
					class:active={severityFilter === 'error'}
					aria-selected={severityFilter === 'error'}
					onclick={() => (severityFilter = 'error')}
				>
					Errors
				</button>
			</div>
			<ul>
				{#each steps as step}
					<li data-state={step.state}>
						<strong>{step.label}</strong>
						<span>{step.detail}</span>
					</li>
				{/each}
			</ul>
			{#if filteredIssueGroups.length > 0}
				<div class="issues">
					<h3>Parsing diagnostics by source</h3>
					{#each filteredIssueGroups as group}
						<section class="issue-group">
							<header>
								<strong>{group.source}</strong>
								<span>{group.warnings} warnings, {group.errors} errors</span>
							</header>
							{#if group.summaries.length > 0}
								<ul class="summary-list" aria-label={`Repeated diagnostics summary for ${group.source}`}>
									{#each group.summaries as summary}
										<li data-level={summary.level}>
											<strong>{summary.count}x {summary.level === 'warning' ? 'Warning' : 'Error'}</strong>
											<span>{summary.message}</span>
										</li>
									{/each}
								</ul>
							{/if}
							<details>
								<summary>Show first 20 samples</summary>
								<ul>
									{#each group.items as issue}
										<li data-level={issue.level}>
											<strong>{issue.level === 'warning' ? 'Warning' : 'Error'}</strong>
											<span>{issue.message}</span>
										</li>
									{/each}
								</ul>
							</details>
						</section>
					{/each}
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

	.counts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 0.7rem;
	}

	.counts span {
		padding: 0.28rem 0.55rem;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.06);
		color: #d4e7e8;
		font-size: 0.74rem;
	}

	.count.done {
		border: 1px solid rgba(102, 209, 157, 0.26);
	}

	.count.warning {
		border: 1px solid rgba(230, 185, 77, 0.28);
	}

	.count.error {
		border: 1px solid rgba(240, 138, 138, 0.28);
	}

	.severity-filter {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		margin: 0 0 0.85rem;
		padding: 0.2rem;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.03);
		border: 1px solid rgba(138, 168, 178, 0.14);
	}

	.severity-filter button {
		border: 0;
		border-radius: 999px;
		padding: 0.34rem 0.65rem;
		background: transparent;
		color: #d4e7e8;
		font: inherit;
		font-size: 0.74rem;
		cursor: pointer;
	}

	.severity-filter button.active {
		background: rgba(136, 214, 210, 0.18);
		color: #f1fbfb;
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

	.issues {
		margin-top: 1rem;
		padding-top: 1rem;
		border-top: 1px solid rgba(138, 168, 178, 0.14);
		display: grid;
		gap: 0.75rem;
	}

	.issues h3 {
		margin: 0;
		font-size: 0.95rem;
	}

	.issue-group {
		display: grid;
		gap: 0.45rem;
		padding: 0.7rem 0.8rem;
		border-radius: 0.85rem;
		background: rgba(255, 255, 255, 0.025);
	}

	.summary-list {
		margin-top: 0.25rem;
	}

	details {
		display: grid;
		gap: 0.45rem;
	}

	summary {
		cursor: pointer;
		color: #88d6d2;
		font-size: 0.76rem;
	}

	.issue-group header {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.75rem;
		align-items: baseline;
	}

	.issue-group header span {
		font-size: 0.78rem;
		color: #9fb9bd;
	}

	.issues ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.55rem;
	}

	.issues li {
		padding: 0.7rem 0.8rem;
		border-radius: 0.75rem;
		background: rgba(255, 255, 255, 0.03);
		display: grid;
		gap: 0.15rem;
	}

	.issues li[data-level='warning'] {
		border-left: 0.35rem solid #e6b94d;
		background: rgba(230, 185, 77, 0.08);
	}

	.issues li[data-level='error'] {
		border-left: 0.35rem solid #f08a8a;
		background: rgba(240, 138, 138, 0.08);
	}
</style>
