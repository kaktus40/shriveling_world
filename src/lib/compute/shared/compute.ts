/** Clones a typed-array payload when a backend needs to detach from mutable input. */
export function cloneArrayView<T extends Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array | Float64Array>(
	view: T,
): T {
	return view.slice(0) as T;
}

/** Normalizes a stage label into a display-friendly string. */
export function formatComputeStageLabel(stage: string): string {
	return stage.replace(/-/g, ' ');
}
