import type { ComputeGpuCapabilities } from '$lib/compute/backends/types';

export function probeGpuCapabilities(): ComputeGpuCapabilities {
	const webgpu = typeof navigator !== 'undefined' && Boolean((navigator as Partial<Navigator>).gpu);
	const webgl2 = typeof window !== 'undefined' && 'WebGL2RenderingContext' in window;
	return { webgpu, webgl2 };
}
