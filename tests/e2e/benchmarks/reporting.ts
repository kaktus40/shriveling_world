export type ProfileName = 'cpu' | 'webgl2' | 'webgpu';

export type PipelineName = 'country' | 'cone' | 'app';

export interface BenchmarkStep {
	readonly name: string;
	readonly durationMs: number;
	readonly pipeline: PipelineName;
}

/** Lightweight step record for generic HTML reports. */
export interface GenericBenchmarkEntry {
	readonly profile: string;
	readonly profileLabel: string;
	readonly accent: string;
	readonly steps: readonly { readonly name: string; readonly durationMs: number }[];
	readonly datasetKey: string;
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly yearCount: number;
}

export interface ProfileBenchmarkReport {
	readonly profile: ProfileName;
	readonly steps: readonly BenchmarkStep[];
	readonly datasetKey: string;
	readonly inputs: ProfileBenchmarkInputs;
	readonly year: number | null;
	readonly projection: string;
	readonly countryReplayCount: number | null;
	readonly coneReplayCount: number | null;
	readonly coneDescriptorCount: number | null;
	readonly notes?: string;
}

export interface ProfileBenchmarkInputs {
	readonly datasetKey: string;
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly countryCount: number;
	readonly datasetYearCount: number;
	readonly testedYearCount: number;
	readonly testedYears: readonly number[];
	readonly angularPrecisionDeg?: number | null;
}

interface StepComparisonRow {
	readonly name: string;
	readonly pipeline: PipelineName;
	readonly durationsByProfile: Partial<Record<ProfileName, number>>;
}

function totalDuration(report: ProfileBenchmarkReport): number {
	return report.steps.reduce((sum, step) => sum + step.durationMs, 0);
}

function uniqueStepNames(results: readonly ProfileBenchmarkReport[]): readonly string[] {
	const names: string[] = [];
	for (const result of results) {
		for (const step of result.steps) {
			if (!names.includes(step.name)) {
				names.push(step.name);
			}
		}
	}
	return names;
}

function buildComparisonRows(results: readonly ProfileBenchmarkReport[]): readonly StepComparisonRow[] {
	return uniqueStepNames(results).map((name) => {
		const durationsByProfile: Partial<Record<ProfileName, number>> = {};
		let pipeline: PipelineName = 'app';
		for (const result of results) {
			const step = result.steps.find((entry) => entry.name === name);
			if (step) {
				durationsByProfile[result.profile] = step.durationMs;
				pipeline = step.pipeline;
			}
		}
		return { name, pipeline, durationsByProfile };
	});
}

function rowsByPipeline(
	rows: readonly StepComparisonRow[],
	targetPipeline: PipelineName,
): readonly StepComparisonRow[] {
	return rows.filter((row) => row.pipeline === targetPipeline);
}

function formatMarkdownDuration(value: number, fastest: number | null): string {
	const formatted = String(value);
	return fastest !== null && value === fastest ? `**${formatted}**` : formatted;
}

function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

function formatMs(value: number): string {
	return `${value.toLocaleString('en-US')} ms`;
}

function formatMaybeNumber(value: number | null): string {
	return value === null ? 'n/a' : value.toLocaleString('en-US');
}

function profileLabel(profile: ProfileName): string {
	switch (profile) {
		case 'cpu':
			return 'CPU oracle';
		case 'webgl2':
			return 'WebGL2';
		case 'webgpu':
			return 'WebGPU';
	}
}

function profileAccent(profile: ProfileName): string {
	switch (profile) {
		case 'cpu':
			return '#f2c97d';
		case 'webgl2':
			return '#88d6d2';
		case 'webgpu':
			return '#8fa2ff';
	}
}

function renderMatrixSection(
	results: readonly ProfileBenchmarkReport[],
	rows: readonly StepComparisonRow[],
	title: string,
): string {
	if (rows.length === 0) return '';
	const lines: string[] = [];
	lines.push('', `### ${title}`, '');
	lines.push(`| Step | ${results.map((result) => result.profile).join(' | ')} |`);
	lines.push(`| --- | ${results.map(() => '---:').join(' | ')} |`);
	for (const row of rows) {
		const values = results
			.map((result) => row.durationsByProfile[result.profile] ?? null)
			.filter((value): value is number => value !== null);
		const fastest = values.length > 0 ? Math.min(...values) : null;
		lines.push(`| ${row.name} | ${results.map((result) => {
			const value = row.durationsByProfile[result.profile] ?? null;
			return value === null ? 'n/a' : formatMarkdownDuration(value, fastest);
		}).join(' | ')} |`);
	}
	return lines.join('\n');
}

function renderProfileCard(result: ProfileBenchmarkReport): string {
	const total = totalDuration(result);
	const stepCount = result.steps.length;
	const maxStep = Math.max(...result.steps.map((step) => step.durationMs));
	const accent = profileAccent(result.profile);

	return `
		<article class="card" style="--accent:${accent}">
			<div class="card-head">
				<div>
					<p class="eyebrow">${escapeHtml(profileLabel(result.profile))}</p>
					<h2>${escapeHtml(result.profile)}</h2>
				</div>
				<div class="total">${formatMs(total)}</div>
			</div>
			<div class="meta">
				<div><span>Dataset</span><strong>${escapeHtml(result.datasetKey)}</strong></div>
				<div><span>Cities</span><strong>${formatMaybeNumber(result.inputs.cityCount)}</strong></div>
				<div><span>Edges</span><strong>${formatMaybeNumber(result.inputs.edgeCount)}</strong></div>
				<div><span>Countries</span><strong>${formatMaybeNumber(result.inputs.countryCount)}</strong></div>
				<div><span>Dataset Years</span><strong>${formatMaybeNumber(result.inputs.datasetYearCount)}</strong></div>
				<div><span>Tested Years</span><strong>${escapeHtml(result.inputs.testedYears.length > 0 ? result.inputs.testedYears.join(', ') : 'n/a')}</strong></div>
				<div><span>Year</span><strong>${escapeHtml(String(result.year ?? 'n/a'))}</strong></div>
				<div><span>Projection</span><strong>${escapeHtml(result.projection)}</strong></div>
				<div><span>Country replays</span><strong>${formatMaybeNumber(result.countryReplayCount)}</strong></div>
				<div><span>Cone replays</span><strong>${formatMaybeNumber(result.coneReplayCount)}</strong></div>
				<div><span>Cone descriptors</span><strong>${formatMaybeNumber(result.coneDescriptorCount)}</strong></div>
			</div>
			<div class="bars" aria-label="${escapeHtml(result.profile)} timings">
				${result.steps
					.map((step) => {
						const width = maxStep === 0 ? 0 : Math.max(6, Math.round((step.durationMs / maxStep) * 100));
						return `
							<div class="bar-row">
								<span>${escapeHtml(step.name)}</span>
								<div class="bar-track"><div class="bar-fill" style="width:${width}%"></div></div>
								<strong>${formatMs(step.durationMs)}</strong>
							</div>
						`;
					})
					.join('')}
			</div>
			${result.notes ? `<p class="note">${escapeHtml(result.notes)}</p>` : ''}
			<p class="foot">Measured in ${stepCount} step${stepCount > 1 ? 's' : ''}.</p>
		</article>
	`;
}

export function renderMarkdownReport(results: readonly ProfileBenchmarkReport[], generatedAtIso: string): string {
	const allRows = buildComparisonRows(results);
	const appRows = rowsByPipeline(allRows, 'app');
	const countryRows = rowsByPipeline(allRows, 'country');
	const coneRows = rowsByPipeline(allRows, 'cone');

	const lines: string[] = [];
	lines.push('# App Profile Benchmark');
	lines.push('');
	lines.push(`Generated at: ${generatedAtIso}`);
	lines.push('', '## Inputs', '');
	lines.push('| Profile | Dataset | Cities | Edges | Countries | Dataset years | Tested years | Angular precision | Country replays | Cone replays | Cone descriptors |');
	lines.push('| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |');
	for (const result of results) {
		const input = result.inputs;
		lines.push(`| ${result.profile} | ${input.datasetKey} | ${input.cityCount} | ${input.edgeCount} | ${input.countryCount} | ${input.datasetYearCount} | ${input.testedYears.length > 0 ? input.testedYears.join(', ') : 'n/a'} (${input.testedYearCount}) | ${input.angularPrecisionDeg ?? 'n/a'} | ${formatMaybeNumber(result.countryReplayCount)} | ${formatMaybeNumber(result.coneReplayCount)} | ${formatMaybeNumber(result.coneDescriptorCount)} |`);
	}
	lines.push('', '## Step Matrix', '');
	if (appRows.length > 0) {
		lines.push(renderMatrixSection(results, appRows, 'App / Preparation Pipeline'));
	}
	lines.push(renderMatrixSection(results, countryRows, 'Country Pipeline'));
	if (coneRows.length > 0) {
		lines.push(renderMatrixSection(results, coneRows, 'Cone Pipeline'));
	}
	lines.push('', 'Smallest duration per row is bold.', '');
	lines.push('## Timing Details');
	lines.push('');
	lines.push('| Profile | Dataset | Year | Projection | Country replays | Cone replays | Step | Pipeline | Duration (ms) |');
	lines.push('| --- | --- | ---: | --- | ---: | ---: | --- | --- | ---: |');
	for (const result of results) {
		for (const step of result.steps) {
			lines.push(
				`| ${result.profile} | ${result.datasetKey} | ${result.year ?? 'n/a'} | ${result.projection} | ${result.countryReplayCount ?? 'n/a'} | ${result.coneReplayCount ?? 'n/a'} | ${step.name} | ${step.pipeline} | ${step.durationMs} |`,
			);
		}
	}
	lines.push('');
	lines.push('## Summary');
	lines.push('');
	for (const result of results) {
		const total = totalDuration(result);
		lines.push(`- ${result.profile}: ${total} ms total across ${result.steps.length} measured steps`);
	}
	return lines.join('\n');
}

function renderHtmlMatrixTable(
	results: readonly ProfileBenchmarkReport[],
	rows: readonly StepComparisonRow[],
	title: string,
): string {
	if (rows.length === 0) return '';

	const rowsHtml = rows
		.map((row) => {
			const rowDurations = results
				.map((result) => row.durationsByProfile[result.profile] ?? null)
				.filter((value): value is number => value !== null);
			const fastest = rowDurations.length > 0 ? Math.min(...rowDurations) : null;
			return `
				<tr>
					<td><strong>${escapeHtml(row.name)}</strong></td>
					${results
						.map((result) => {
							const value = row.durationsByProfile[result.profile] ?? null;
							if (value === null) {
								return '<td class="missing">—</td>';
							}
							const className = value === fastest ? 'metric fastest' : 'metric';
							return `<td class="${className}">${formatMs(value)}</td>`;
						})
						.join('')}
				</tr>
			`;
		})
		.join('');

	return `
		<h3>${escapeHtml(title)}</h3>
		<table>
			<thead>
				<tr>
					<th>Step</th>
					${results.map((result) => `<th>${escapeHtml(profileLabel(result.profile))}</th>`).join('')}
				</tr>
			</thead>
			<tbody>
				${rowsHtml}
			</tbody>
		</table>
	`;
}

export function renderHtmlReport(results: readonly ProfileBenchmarkReport[], generatedAtIso: string): string {
	const datasetKeys = [...new Set(results.map((result) => result.datasetKey))];
	const allComparisonRows = buildComparisonRows(results);
	const appRows = rowsByPipeline(allComparisonRows, 'app');
	const countryRows = rowsByPipeline(allComparisonRows, 'country');
	const coneRows = rowsByPipeline(allComparisonRows, 'cone');
	const totals = results.map((result) => ({
		profile: result.profile,
		label: profileLabel(result.profile),
		total: totalDuration(result),
		stepCount: result.steps.length,
		accent: profileAccent(result.profile),
	}));
	const fastestTotal = Math.min(...totals.map((entry) => entry.total));
	const widestTotal = Math.max(...totals.map((entry) => entry.total));

	return `<!doctype html>
<html lang="fr">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width,initial-scale=1">
	<title>App Profile Benchmark</title>
	<style>
		:root {
			color-scheme: dark;
			--bg: #071013;
			--panel: rgba(10, 20, 24, 0.82);
			--panel-border: rgba(138, 168, 178, 0.18);
			--text: #e5efef;
			--muted: #9cb3b8;
			--accent: #88d6d2;
			--shadow: 0 24px 80px rgba(0, 0, 0, 0.35);
		}
		* { box-sizing: border-box; }
		body {
			margin: 0;
			min-height: 100vh;
			font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
			color: var(--text);
			background:
				radial-gradient(circle at top left, rgba(136, 214, 210, 0.18), transparent 30%),
				radial-gradient(circle at bottom right, rgba(143, 162, 255, 0.14), transparent 28%),
				var(--bg);
		}
		main { max-width: 1280px; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
		header { display: grid; gap: 0.75rem; margin-bottom: 1.5rem; }
		.kicker { margin: 0; text-transform: uppercase; letter-spacing: 0.18em; font-size: 0.72rem; color: var(--accent); }
		h1 { margin: 0; font-size: clamp(2rem, 4vw, 3.5rem); line-height: 0.95; }
		.subtitle { margin: 0; max-width: 72ch; color: var(--muted); line-height: 1.55; }
		.meta-strip { display: flex; flex-wrap: wrap; gap: 0.75rem; color: var(--muted); font-size: 0.88rem; }
		.meta-pill { padding: 0.4rem 0.7rem; border: 1px solid var(--panel-border); border-radius: 999px; background: rgba(255,255,255,0.03); }
		.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 1rem; margin: 1.5rem 0 2rem; }
		.card, .panel { border: 1px solid var(--panel-border); border-radius: 1.1rem; background: var(--panel); box-shadow: var(--shadow); backdrop-filter: blur(14px); }
		.card { padding: 1rem; position: relative; overflow: hidden; }
		.card::before { content: ""; position: absolute; inset: 0 auto auto 0; width: 100%; height: 3px; background: linear-gradient(90deg, var(--accent), rgba(255,255,255,0)); }
		.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
		.eyebrow { margin: 0 0 0.2rem; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.12em; color: var(--accent); }
		h2 { margin: 0; font-size: 1.15rem; }
		.total { font-size: 1.4rem; font-weight: 700; white-space: nowrap; }
		.meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.6rem 0.8rem; margin: 0.9rem 0 1rem; }
		.meta div { display: grid; gap: 0.14rem; }
		.meta span { font-size: 0.72rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; }
		.meta strong { font-size: 0.92rem; font-weight: 600; }
		.bars { display: grid; gap: 0.5rem; }
		.bar-row { display: grid; grid-template-columns: 1fr 3fr auto; gap: 0.55rem; align-items: center; font-size: 0.84rem; }
		.bar-track { height: 0.65rem; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
		.bar-fill { height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--accent), rgba(255,255,255,0.16)); }
		.note, .foot, .panel-note { margin: 0.85rem 0 0; color: var(--muted); line-height: 1.5; font-size: 0.84rem; }
		.panel { padding: 1rem; }
		.panel h3 { margin: 0 0 0.75rem; font-size: 1rem; }
		.panel > h3:not(:first-child) { margin-top: 1.5rem; }
		table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
		th, td { padding: 0.75rem 0.7rem; border-bottom: 1px solid rgba(138,168,178,0.14); text-align: left; vertical-align: top; }
		th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.08em; }
		td.metric { font-variant-numeric: tabular-nums; font-weight: 600; }
		td.fastest { color: #caffd4; }
		td.missing { color: #7f9398; }
		section.panel-grid { display: grid; grid-template-columns: 1fr; gap: 1rem; }
		@media (min-width: 980px) { section.panel-grid { grid-template-columns: 1.35fr 0.65fr; } }
		.summary-list { display: grid; gap: 0.65rem; }
		.summary-row { display: flex; align-items: center; gap: 0.75rem; }
		.summary-row .label { min-width: 6.5rem; font-size: 0.88rem; }
		.summary-row .track { flex: 1; height: 0.8rem; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
		.summary-row .fill { height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--accent), rgba(255,255,255,0.16)); }
		.summary-row .value { min-width: 5.75rem; text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
	</style>
</head>
<body>
	<main>
		<header>
			<p class="kicker">Playwright benchmark report</p>
			<h1>App profile timings</h1>
			<p class="subtitle">
				Comparison of the browser-facing replay pipeline across compute profiles, using the larger dataset
				${escapeHtml(datasetKeys.join(', '))}. Steps are grouped by pipeline (Country / Cone / App).
				The HTML is self-contained so it can be opened directly from
				<code>benchmark/reports</code>.
			</p>
			<div class="meta-strip">
				<span class="meta-pill">Generated at ${escapeHtml(generatedAtIso)}</span>
				<span class="meta-pill">Profiles ${results.length}</span>
				<span class="meta-pill">Dataset ${escapeHtml(datasetKeys.join(', '))}</span>
			</div>
		</header>

		<section class="grid" aria-label="Profile summary">
			${totals
				.map((entry) => {
					const pct = widestTotal === 0 ? 0 : Math.round((entry.total / widestTotal) * 100);
					return `
					<article class="card" style="--accent:${entry.accent}">
						<div class="card-head">
							<div>
								<p class="eyebrow">${escapeHtml(entry.label)}</p>
								<h2>${escapeHtml(entry.profile)}</h2>
							</div>
							<div class="total">${formatMs(entry.total)}</div>
						</div>
						<div class="summary-list">
							<div class="summary-row">
								<span class="label">Share</span>
								<div class="track"><div class="fill" style="width:${pct}%"></div></div>
								<span class="value">${entry.stepCount} steps</span>
							</div>
							<div class="summary-row">
								<span class="label">Fastest</span>
								<div class="track"><div class="fill" style="width:${widestTotal === 0 ? 0 : Math.round((fastestTotal / widestTotal) * 100)}%"></div></div>
								<span class="value">${formatMs(fastestTotal)}</span>
							</div>
						</div>
					</article>`;
				})
				.join('')}
		</section>

		<section class="panel-grid">
			<article class="panel">
				<h3>Step comparison</h3>
				${appRows.length > 0 ? renderHtmlMatrixTable(results, appRows, 'App / Preparation Pipeline') : ''}
				${renderHtmlMatrixTable(results, countryRows, 'Country Pipeline')}
				${coneRows.length > 0 ? renderHtmlMatrixTable(results, coneRows, 'Cone Pipeline') : ''}
			</article>

			<aside class="panel">
				<h3>Report notes</h3>
				<div class="panel-note">
					<p>Le dataset de référence utilisé pour ce benchmark est plus lourd que <code>demo-reduced</code> afin de faire ressortir les écarts entre profils.</p>
					<p>Le rapport JSON reste la source de vérité et la page HTML sert d’analyse visuelle rapide.</p>
				</div>
				<div class="panel-note">
					<p><strong>Dataset:</strong> ${escapeHtml(datasetKeys.join(', '))}</p>
					<p><strong>Generated:</strong> ${escapeHtml(generatedAtIso)}</p>
				</div>
			</aside>
		</section>

		<section class="grid" aria-label="Profile details">
			${results.map(renderProfileCard).join('')}
		</section>
	</main>
</body>
</html>`;
}

export function renderGenericHtmlReport(
	title: string,
	subtitle: string,
	entries: readonly GenericBenchmarkEntry[],
	generatedAtIso: string,
): string {
	const allStepNames: string[] = [];
	for (const entry of entries) {
		for (const step of entry.steps) {
			if (!allStepNames.includes(step.name)) allStepNames.push(step.name);
		}
	}
	const totals = entries.map((entry) => ({
		profile: entry.profile,
		label: entry.profileLabel,
		total: entry.steps.reduce((sum, s) => sum + s.durationMs, 0),
		stepCount: entry.steps.length,
		accent: entry.accent,
	}));
	const fastestTotal = Math.min(...totals.map((e) => e.total));
	const widestTotal = Math.max(...totals.map((e) => e.total));

	const matrixRows = allStepNames.map((name) => {
		const values = entries
			.map((e) => e.steps.find((s) => s.name === name)?.durationMs ?? null)
			.filter((v): v is number => v !== null);
		const fastest = values.length > 0 ? Math.min(...values) : null;
		return { name, values: entries.map((e) => e.steps.find((s) => s.name === name)?.durationMs ?? null), fastest };
	});

	const matrixHtml = matrixRows
		.map((row) => {
			const rowAccent = entries.find((_, i) => row.values[i] !== null && row.values[i] === row.fastest)?.accent ?? '#88d6d2';
			return `
			<tr>
				<td><strong>${escapeHtml(row.name)}</strong></td>
				${row.values
					.map((v, i) => {
						if (v === null) return '<td class="missing">—</td>';
						const cls = v === row.fastest ? 'metric fastest' : 'metric';
						return `<td class="${cls}"${v === row.fastest ? ` style="--accent:${entries[i]?.accent ?? '#88d6d2'}"` : ''}>${formatMs(v)}</td>`;
					})
					.join('')}
			</tr>`;
		})
		.join('');

	const cardsHtml = entries
		.map((entry) => {
			const total = entry.steps.reduce((sum, s) => sum + s.durationMs, 0);
			const maxStep = Math.max(...entry.steps.map((s) => s.durationMs));
			return `
			<article class="card" style="--accent:${entry.accent}">
				<div class="card-head">
					<div>
						<p class="eyebrow">${escapeHtml(entry.profileLabel)}</p>
						<h2>${escapeHtml(entry.profile)}</h2>
					</div>
					<div class="total">${formatMs(total)}</div>
				</div>
				<div class="meta">
					<div><span>Dataset</span><strong>${escapeHtml(entry.datasetKey)}</strong></div>
					<div><span>Cities</span><strong>${formatMaybeNumber(entry.cityCount)}</strong></div>
					<div><span>Edges</span><strong>${formatMaybeNumber(entry.edgeCount)}</strong></div>
					<div><span>Years</span><strong>${formatMaybeNumber(entry.yearCount)}</strong></div>
				</div>
				<div class="bars">
					${entry.steps
						.map((step) => {
							const w = maxStep === 0 ? 0 : Math.max(6, Math.round((step.durationMs / maxStep) * 100));
							return `
							<div class="bar-row">
								<span>${escapeHtml(step.name)}</span>
								<div class="bar-track"><div class="bar-fill" style="width:${w}%"></div></div>
								<strong>${formatMs(step.durationMs)}</strong>
							</div>`;
						})
						.join('')}
				</div>
				<p class="foot">${entry.stepCount > 0 ? `Measured in ${entry.stepCount} step${entry.stepCount > 1 ? 's' : ''}.` : ''}</p>
			</article>`;
		})
		.join('');

	return `<!doctype html>
<html lang="fr">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width,initial-scale=1">
	<title>${escapeHtml(title)}</title>
	<style>
		:root {
			color-scheme: dark;
			--bg: #071013;
			--panel: rgba(10, 20, 24, 0.82);
			--panel-border: rgba(138, 168, 178, 0.18);
			--text: #e5efef;
			--muted: #9cb3b8;
			--accent: #88d6d2;
			--shadow: 0 24px 80px rgba(0, 0, 0, 0.35);
		}
		* { box-sizing: border-box; }
		body {
			margin: 0;
			min-height: 100vh;
			font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
			color: var(--text);
			background:
				radial-gradient(circle at top left, rgba(136, 214, 210, 0.18), transparent 30%),
				radial-gradient(circle at bottom right, rgba(143, 162, 255, 0.14), transparent 28%),
				var(--bg);
		}
		main {
			max-width: 1280px;
			margin: 0 auto;
			padding: 2rem 1.25rem 3rem;
		}
		header { display: grid; gap: 0.75rem; margin-bottom: 1.5rem; }
		.kicker {
			margin: 0;
			text-transform: uppercase;
			letter-spacing: 0.18em;
			font-size: 0.72rem;
			color: var(--accent);
		}
		h1 { margin: 0; font-size: clamp(2rem, 4vw, 3.5rem); line-height: 0.95; }
		.subtitle { margin: 0; max-width: 72ch; color: var(--muted); line-height: 1.55; }
		.meta-strip { display: flex; flex-wrap: wrap; gap: 0.75rem; color: var(--muted); font-size: 0.88rem; }
		.meta-pill { padding: 0.4rem 0.7rem; border: 1px solid var(--panel-border); border-radius: 999px; background: rgba(255,255,255,0.03); }
		.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 1rem; margin: 1.5rem 0 2rem; }
		.card, .panel { border: 1px solid var(--panel-border); border-radius: 1.1rem; background: var(--panel); box-shadow: var(--shadow); backdrop-filter: blur(14px); }
		.card { padding: 1rem; position: relative; overflow: hidden; }
		.card::before {
			content: "";
			position: absolute;
			inset: 0 auto auto 0;
			width: 100%;
			height: 3px;
			background: linear-gradient(90deg, var(--accent), rgba(255,255,255,0));
		}
		.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
		.eyebrow { margin: 0 0 0.2rem; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.12em; color: var(--accent); }
		h2 { margin: 0; font-size: 1.15rem; }
		.total { font-size: 1.4rem; font-weight: 700; white-space: nowrap; }
		.meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.6rem 0.8rem; margin: 0.9rem 0 1rem; }
		.meta div { display: grid; gap: 0.14rem; }
		.meta span { font-size: 0.72rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; }
		.meta strong { font-size: 0.92rem; font-weight: 600; }
		.bars { display: grid; gap: 0.5rem; }
		.bar-row { display: grid; grid-template-columns: 1fr 3fr auto; gap: 0.55rem; align-items: center; font-size: 0.84rem; }
		.bar-track { height: 0.65rem; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
		.bar-fill { height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--accent), rgba(255,255,255,0.16)); }
		.note, .foot { margin: 0.85rem 0 0; color: var(--muted); line-height: 1.5; font-size: 0.84rem; }
		.panel { padding: 1rem; }
		.panel h3 { margin: 0 0 0.75rem; font-size: 1rem; }
		.panel > h3:not(:first-child) { margin-top: 1.5rem; }
		table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
		th, td { padding: 0.75rem 0.7rem; border-bottom: 1px solid rgba(138,168,178,0.14); text-align: left; vertical-align: top; }
		th { color: var(--muted); font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.08em; }
		td.metric { font-variant-numeric: tabular-nums; font-weight: 600; }
		td.fastest { color: #caffd4; }
		td.missing { color: #7f9398; }
	</style>
</head>
<body>
	<main>
		<header>
			<p class="kicker">Benchmark report</p>
			<h1>${escapeHtml(title)}</h1>
			<p class="subtitle">${escapeHtml(subtitle)}</p>
			<div class="meta-strip">
				<span class="meta-pill">Generated at ${escapeHtml(generatedAtIso)}</span>
				<span class="meta-pill">Profiles ${entries.length}</span>
			</div>
		</header>

		<section class="grid" aria-label="Profile summary">
			${totals
				.map((entry) => {
					const pct = widestTotal === 0 ? 0 : Math.round((entry.total / widestTotal) * 100);
					return `
					<article class="card" style="--accent:${entry.accent}">
						<div class="card-head">
							<div>
								<p class="eyebrow">${escapeHtml(entry.label)}</p>
								<h2>${escapeHtml(entry.profile)}</h2>
							</div>
							<div class="total">${formatMs(entry.total)}</div>
						</div>
						<div class="meta">
							<div class="summary-row" style="display:flex;align-items:center;gap:0.75rem;grid-column:1/-1">
								<span class="label" style="min-width:6.5rem;font-size:0.88rem">Share</span>
								<div class="track" style="flex:1;height:0.8rem;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden">
									<div class="fill" style="height:100%;border-radius:inherit;background:linear-gradient(90deg,${entry.accent},rgba(255,255,255,0.16));width:${pct}%"></div>
								</div>
								<span class="value" style="min-width:5.75rem;text-align:right;font-variant-numeric:tabular-nums;font-weight:600">${entry.stepCount} steps</span>
							</div>
						</div>
					</article>`;
				})
				.join('')}
		</section>

		<article class="panel">
			<h3>Step matrix — durations (ms), smallest per row highlighted</h3>
			<table>
				<thead>
					<tr>
						<th>Step</th>
						${entries.map((e) => `<th>${escapeHtml(e.profileLabel)}</th>`).join('')}
					</tr>
				</thead>
				<tbody>
					${matrixHtml}
				</tbody>
			</table>
		</article>

		<section class="grid" aria-label="Profile details">
			${cardsHtml}
		</section>
	</main>
</body>
</html>`;
}
