import type { ComputeReplayBoundary } from '$lib/compute/core';

export type { ComputeReplayBoundary } from '$lib/compute/core';

export type Listener<T> = (value: T) => void;

export interface EventEmitter<T> {
	on(fn: Listener<T>): () => void;
	emit(value: T): void;
}

export function createEventEmitter<T>(): EventEmitter<T> {
	const listeners = new Set<Listener<T>>();
	return {
		on(fn: Listener<T>): () => void {
			listeners.add(fn);
			return () => { listeners.delete(fn); };
		},
		emit(value: T): void {
			for (const fn of listeners) fn(value);
		},
	};
}
