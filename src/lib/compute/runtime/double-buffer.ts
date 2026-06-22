/** Simple double buffer wrapper used by replay stages. */
export interface DoubleBuffer<T> {
	front: T;
	back: T;
	swap(): void;
}

/** Creates a mutable double buffer. */
export function createDoubleBuffer<T>(front: T, back: T): DoubleBuffer<T> {
	let currentFront = front;
	let currentBack = back;

	return {
		get front(): T {
			return currentFront;
		},
		set front(value: T) {
			currentFront = value;
		},
		get back(): T {
			return currentBack;
		},
		set back(value: T) {
			currentBack = value;
		},
		swap(): void {
			[currentFront, currentBack] = [currentBack, currentFront];
		},
	};
}
