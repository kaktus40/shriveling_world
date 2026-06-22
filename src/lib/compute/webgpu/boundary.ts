import type { DatasetDiagnostic } from '../../domain/data';
import type { ComputeResult, StageTiming } from '../core';
import type { ComputeProjectionOptions, ComputeStage, ComputeOptions } from '../core/types';
import type { GpuBufferAllocation } from './buffers';
import type { WebGpuComputeContext, WebGpuComputeResources } from './types';
import { runWebGpuBoundaryRaycastPass } from './passes/boundary-algebre';
import { runWebGpuFinalCountriesPass } from './passes/final-countries';

/** Runs the WebGPU boundary comparison stage for every GeoJSON result. */
export async function runWebGpuBoundaryStages(
	context: WebGpuComputeContext,
	result: ComputeResult,
	geojsonRun: ComputeResult['geojsonRuns'][number],
	resources: WebGpuComputeResources,
	projection?: ComputeProjectionOptions,
	options: ComputeOptions = {},
): Promise<{
	timing: StageTiming;
	extraTimings?: StageTiming[];
	diagnostics: DatasetDiagnostic[];
	townBoundaryAngular?: GpuBufferAllocation;
	townBoundaryEcef?: GpuBufferAllocation;
	finalCountries?: ComputeResult['geojsonRuns'][number]['finalCountries'];
}> {
	const shouldRun = (stage: ComputeStage) => !options.passFilter || options.passFilter.includes(stage);
	const emitProgress = (stage: ComputeStage, detail: string): void => {
		options.onProgress?.({
			stage,
			scope: 'precompute',
			profile: 'webgpu',
			status: 'started',
			detail,
		});
	};
	if (!shouldRun('geojson-boundary-raycast')) {
		return {
			timing: {
				stage: 'geojson-boundary-raycast',
				scope: 'precompute',
				profile: 'webgpu',
				startedAtMs: 0,
				endedAtMs: 0,
				durationMs: 0,
			},
			diagnostics: [],
			finalCountries: geojsonRun.finalCountries,
		};
	}

	const boundaryPass = await runWebGpuBoundaryRaycastPass({
		context,
		result,
		geojsonRun,
		resources,
	});

	let finalCountries = geojsonRun.finalCountries;
	let extraTimings = boundaryPass.extraTimings ? [...boundaryPass.extraTimings] : undefined;
	let diagnostics = [...boundaryPass.diagnostics];
	if (!finalCountries && shouldRun('final-countries-precompute')) {
		emitProgress('final-countries-precompute', 'Preparing WebGPU final countries sub-pass.');
		const finalCountriesPass = await runWebGpuFinalCountriesPass({
			context,
			geojsonRun,
			resources,
			options: {
				...options,
				projection,
			},
			onProgress: (detail) => {
				options.onProgress?.({
					stage: 'final-countries-precompute',
					scope: 'precompute',
					profile: 'webgpu',
					status: 'started',
					detail,
				});
			},
		});
		finalCountries = finalCountriesPass.finalCountries;
		extraTimings = [...(extraTimings ?? []), finalCountriesPass.timing];
		diagnostics = [...diagnostics, ...finalCountriesPass.diagnostics];
	}

	return {
		...boundaryPass,
		extraTimings,
		diagnostics,
		finalCountries,
	};
}
