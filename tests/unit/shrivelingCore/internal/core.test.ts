import { describe, it, expect, vi } from 'vitest';
import { createEventEmitter } from '$lib/shrivelingCore/internal/core';

describe('createEventEmitter', () => {
	it('emits values to subscribers', () => {
		const emitter = createEventEmitter<number>();
		const values: number[] = [];
		emitter.on((value) => values.push(value));
		emitter.emit(1);
		emitter.emit(2);
		expect(values).toEqual([1, 2]);
	});

	it('unsubscribe stops emissions', () => {
		const emitter = createEventEmitter<string>();
		const values: string[] = [];
		const unsub = emitter.on((value) => values.push(value));
		emitter.emit('a');
		unsub();
		emitter.emit('b');
		expect(values).toEqual(['a']);
	});

	it('supports multiple subscribers', () => {
		const emitter = createEventEmitter<boolean>();
		const a: boolean[] = [];
		const b: boolean[] = [];
		emitter.on((v) => a.push(v));
		emitter.on((v) => b.push(v));
		emitter.emit(true);
		expect(a).toEqual([true]);
		expect(b).toEqual([true]);
	});
});
