import type { ComputeGpuCapabilities } from './types';

/**
 * Detects the GPU compute capabilities of the current browser environment.
 *
 * The check is intentionally lightweight (feature presence) so it can run at
 * launch without allocating contexts. Actual engine creation in
 * {@link createBabylonEngine} performs the real context/device acquisition and
 * is the source of truth for availability.
 */
export function probeGpuCapabilities(): ComputeGpuCapabilities {
	const webgpu = typeof navigator !== 'undefined' && Boolean((navigator as Partial<Navigator>).gpu);
	const webgl2 = typeof window !== 'undefined' && 'WebGL2RenderingContext' in window;
	return { webgpu, webgl2 };
}
