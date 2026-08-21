import { describe, expect, it } from 'vitest';
import { computeSlidingWindow } from '$lib/domain/pipeline/annual-cache-manager';

describe('computeSlidingWindow', () => {
	it('returns a window centered on the requested year', () => {
		const years = [2000, 2001, 2002, 2003, 2004, 2005, 2006];
		const result = computeSlidingWindow(years, 2003, 5);
		expect(result).toEqual([2001, 2002, 2003, 2004, 2005]);
	});

	it('clamps to the start of the array when the window would overflow backwards', () => {
		const years = [2000, 2001, 2002, 2003, 2004];
		const result = computeSlidingWindow(years, 2000, 5);
		expect(result).toEqual([2000, 2001, 2002, 2003, 2004]);
	});

	it('clamps to the end of the array when the window would overflow forwards', () => {
		const years = [2000, 2001, 2002, 2003, 2004];
		const result = computeSlidingWindow(years, 2004, 5);
		expect(result).toEqual([2000, 2001, 2002, 2003, 2004]);
	});

	it('returns the full array when windowSize >= array length', () => {
		const years = [2000, 2001, 2002];
		const result = computeSlidingWindow(years, 2001, 10);
		expect(result).toEqual([2000, 2001, 2002]);
	});

	it('returns an empty array for empty input', () => {
		expect(computeSlidingWindow([], 2000, 5)).toEqual([]);
	});

	it('falls back to the start when centerYear is not found', () => {
		const years = [2000, 2001, 2002, 2003, 2004];
		const result = computeSlidingWindow(years, 1999, 3);
		expect(result).toEqual([2000, 2001, 2002]);
	});

	it('handles an even window size', () => {
		const years = [2000, 2001, 2002, 2003, 2004, 2005, 2006];
		const result = computeSlidingWindow(years, 2003, 4);
		expect(result).toEqual([2001, 2002, 2003, 2004]);
	});
});
