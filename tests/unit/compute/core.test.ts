import { describe, expect, it } from 'vitest';
import { createAnnualCache, createComputeSession, resolveReplayBoundary, selectComputeProfile } from '$lib/compute/core';

describe('compute core', () => {
	it('stores annual cache entries by year', () => {
		const cache = createAnnualCache<{ tMin: Float32Array }>();
		const payload = { tMin: new Float32Array([1, 2, 3]) };

		cache.set(2024, payload, 'background');

		expect(cache.has(2024)).toBe(true);
		expect(cache.get(2024)).toBe(payload);
		expect(cache.entries()).toHaveLength(1);
	});

	it('keeps the dirty gate and tick counter together', () => {
		const session = createComputeSession(2);

		session.markDirty('final-cones-precompute');
		expect(session.getDirtyStage()).toBe('final-cones-precompute');
		expect(session.advanceTick()).toBe(false);
		expect(session.consumeReplayGate()).toBe(false);
		expect(session.advanceTick()).toBe(true);
		expect(session.consumeReplayGate()).toBe(true);
		expect(session.getDirtyStage()).toBeUndefined();
	});

	it('resolves the minimal replay boundary by input change', () => {
		expect(resolveReplayBoundary({ datasetChanged: true })).toEqual({
			reason: 'dataset',
			stage: 'ingestion',
		});
		expect(resolveReplayBoundary({ yearChanged: true })).toEqual({
			reason: 'year',
			stage: 'raw-cones-precompute',
		});
		expect(resolveReplayBoundary({ projectionChanged: true })).toEqual({
			reason: 'projection',
			stage: 'final-countries',
		});
		expect(resolveReplayBoundary({ countryExtrusionChanged: true })).toEqual({
			reason: 'country-extrusion',
			stage: 'final-countries',
		});
		expect(resolveReplayBoundary({ curveVisibilityChanged: true })).toEqual({
			reason: 'display',
			stage: 'final-curves-precompute',
		});
	});

	it('prefers webgpu when available', () => {
		expect(selectComputeProfile({ webgpu: true, webgl2: true })).toBe('webgpu');
		expect(selectComputeProfile({ webgl2: true })).toBe('webgl2');
		expect(selectComputeProfile({})).toBe('cpu');
	});
});
