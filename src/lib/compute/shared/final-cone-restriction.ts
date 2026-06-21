import type { FinalConeRestrictionMode } from '../../domain/precompute';

/** Encodes the canonical final-cone restriction mode into a shader-friendly integer. */
export function encodeFinalConeRestrictionMode(mode: FinalConeRestrictionMode): number {
	switch (mode) {
		case 'raw':
			return 0;
		case 'country-only':
			return 1;
		case 'cones-only':
			return 2;
		case 'country-and-cones':
		default:
			return 3;
	}
}

/** Decodes the integer representation of the final-cone restriction mode. */
export function decodeFinalConeRestrictionMode(code: number): FinalConeRestrictionMode {
	switch (code) {
		case 0:
			return 'raw';
		case 1:
			return 'country-only';
		case 2:
			return 'cones-only';
		case 3:
		default:
			return 'country-and-cones';
	}
}
