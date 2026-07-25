import { describe, expect, it } from 'vitest';
import {
	encodeFinalConeRestrictionMode,
} from '$lib/compute/shared/final-cone-restriction';
import { decodeFinalConeRestrictionMode } from '../../helpers/final-cone-restriction';

describe('final cone restriction mode contract', () => {
	it('encodes the restriction modes symmetrically', () => {
		for (const mode of ['raw', 'cones-only', 'country-only', 'country-and-cones'] as const) {
			expect(decodeFinalConeRestrictionMode(encodeFinalConeRestrictionMode(mode))).toBe(mode);
		}
	});

	it('falls back to country-and-cones for unknown values', () => {
		expect(decodeFinalConeRestrictionMode(999)).toBe('country-and-cones');
	});
});
