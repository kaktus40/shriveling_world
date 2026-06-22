import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'vitest';

const ROOT = process.cwd();

function readText(...segments: string[]): string {
	return readFileSync(resolve(ROOT, ...segments), 'utf8');
}

test('curve geometry resources and shaders stay aligned on the final-curves contract', () => {
	const webgl2Resources = readText('src/lib/compute/webgl2/resources.ts');
	const webgpuResources = readText('src/lib/compute/webgpu/resources.ts');
	const webgl2Pass = readText('src/lib/compute/webgl2/passes/curve-geometry/index.ts');
	const webgpuPass = readText('src/lib/compute/webgpu/passes/curve-geometry/index.ts');
	const webgpuBuffers = readText('src/lib/compute/webgpu/passes/curve-geometry/buffers.ts');
	const webgl2Shader = readText('src/lib/compute/kernels/curve-geometry/webgl2.vert');
	const webgpuShader = readText('src/lib/compute/kernels/curve-geometry/webgpu.wgsl');

	assert.ok(webgl2Resources.includes("name: 'curve-geometry'"));
	assert.ok(webgl2Resources.includes("stage: 'final-curves-precompute'"));
	assert.ok(webgpuResources.includes("buildPassContract('curve-geometry', 'final-curves-precompute'"));

	assert.ok(webgl2Pass.includes("input.options.curve?.year ?? input.result.dynamicTown?.year ?? input.result.preparedDataset.speedTimeline.span.beginYear"));
	assert.ok(webgl2Pass.includes('projectionPercent: input.options.projection?.percent ?? 0'));
	assert.ok(webgl2Pass.includes('writeGlProjectionUniforms'));

	assert.ok(webgpuPass.includes("input.options.curve?.year ?? input.result.dynamicTown?.year ?? input.result.preparedDataset.speedTimeline.span.beginYear"));
	assert.ok(webgpuPass.includes('projectionPercent: input.options.projection?.percent ?? 0'));
	assert.ok(webgpuBuffers.includes('packProjectionDualSettingsUniformBlock'));

	assert.ok(webgl2Shader.includes('project_display_from_ecef'));
	assert.ok(webgl2Shader.includes('u_projection'));
	assert.ok(webgl2Shader.includes('u_projection_settings_start_a'));
	assert.ok(webgl2Shader.includes('u_projection_settings_end_a'));

	assert.ok(webgpuShader.includes('project_display_from_ecef'));
	assert.ok(webgpuShader.includes('uniforms.projection'));
	assert.ok(webgpuShader.includes('uniforms.projection_settings_start_a'));
	assert.ok(webgpuShader.includes('uniforms.projection_settings_end_a'));
});
