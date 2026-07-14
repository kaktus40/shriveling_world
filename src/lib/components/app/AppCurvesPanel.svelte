<script lang="ts">
	import { curveSettings } from '$lib/application/app/curve-settings';

	function toggleVisibility(): void {
		curveSettings.update((s) => ({ ...s, visible: !s.visible }));
	}

	function setPointsPerCurve(value: number): void {
		curveSettings.update((s) => ({ ...s, pointsPerCurve: Math.max(5, Math.min(360, value)) }));
	}

	function setTubeRadius(value: number): void {
		curveSettings.update((s) => ({ ...s, tubeRadius: Math.max(0.001, Math.min(0.08, value)) }));
	}

	function setOpacity(value: number): void {
		curveSettings.update((s) => ({ ...s, opacity: Math.max(0, Math.min(1, value)) }));
	}

	function setColor(value: string): void {
		const normalized = value.replace('#', '').trim();
		if (normalized.length !== 6) {
			return;
		}
		const r = Number.parseInt(normalized.slice(0, 2), 16) / 255;
		const g = Number.parseInt(normalized.slice(2, 4), 16) / 255;
		const b = Number.parseInt(normalized.slice(4, 6), 16) / 255;
		curveSettings.update((s) => ({ ...s, color: [r, g, b] }));
	}

	function toHex([r, g, b]: readonly [number, number, number]): string {
		return `#${[r, g, b]
			.map((value) => Math.max(0, Math.min(255, Math.round(value * 255))).toString(16).padStart(2, '0'))
			.join('')}`;
	}
</script>

<section class="curves-panel" aria-label="Curve settings">
	<div class="header" data-drag-handle>
		<div>
			<p class="eyebrow">Curves</p>
			<h2>Curve settings</h2>
		</div>
	</div>

	<div class="field toggle-field">
		<span class="label">Curve visibility</span>
		<button type="button" class="pill" class:active={$curveSettings.visible} aria-pressed={$curveSettings.visible ? 'true' : 'false'} data-testid="curve-visibility-toggle" onclick={toggleVisibility}>
			{$curveSettings.visible ? 'Visible' : 'Hidden'}
		</button>
	</div>

	<div class="field">
		<span class="label">Points per curve: {$curveSettings.pointsPerCurve}</span>
		<input type="range" min="5" max="360" step="1" data-testid="curve-points-slider" value={$curveSettings.pointsPerCurve} oninput={(e) => setPointsPerCurve(Number((e.currentTarget as HTMLInputElement).value))} />
	</div>

	<div class="field">
		<span class="label">Tube radius: {$curveSettings.tubeRadius.toFixed(3)}</span>
		<input type="range" min="0.001" max="0.08" step="0.001" data-testid="curve-radius-slider" value={$curveSettings.tubeRadius} oninput={(e) => setTubeRadius(Number((e.currentTarget as HTMLInputElement).value))} />
	</div>

	<div class="field">
		<span class="label">Opacity: {Math.round($curveSettings.opacity * 100)}%</span>
		<input type="range" min="0" max="1" step="0.01" data-testid="curve-opacity-slider" value={$curveSettings.opacity} oninput={(e) => setOpacity(Number((e.currentTarget as HTMLInputElement).value))} />
	</div>

	<div class="field">
		<span class="label">Color</span>
		<input type="color" data-testid="curve-color-picker" value={toHex($curveSettings.color)} onchange={(e) => setColor((e.currentTarget as HTMLInputElement).value)} />
	</div>
</section>

<style>
	.curves-panel { display: grid; gap: 0.55rem; }
	.header { display: flex; align-items: center; justify-content: space-between; cursor: grab; user-select: none; touch-action: none; }
	.eyebrow, .label { margin: 0; text-transform: uppercase; letter-spacing: 0.08em; font-size: 0.68rem; color: #88d6d2; }
	h2 { margin: 0; font-size: 0.96rem; }
	.field { display: grid; gap: 0.28rem; }
	.pill { border: 1px solid rgba(138, 168, 178, 0.16); border-radius: 999px; background: rgba(255, 255, 255, 0.04); color: #d7ecec; font: inherit; padding: 0.3rem 0.55rem; font-size: 0.76rem; cursor: pointer; justify-self: start; }
	.pill.active { border-color: rgba(136, 214, 210, 0.55); background: rgba(136, 214, 210, 0.16); }
	input[type='range'], input[type='color'] { width: 100%; }
	.toggle-field { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
</style>
