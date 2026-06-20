import { computeFinalCountryPrecomputeCpu } from '../../../../domain/precompute';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { FinalCountryPrecompute } from '../../../../domain/precompute';
import type { ComputeResult, StageTiming } from '../../../core';
import { measureAsyncStage } from '../../../core/timing';
import type { ComputeProjectionOptions } from '../../../core/types';
import type { WebGpuComputeResources, WebGpuComputeContext } from '../../types';

export interface WebGpuFinalCountriesPassInput {
	readonly context: WebGpuComputeContext;
	readonly result: ComputeResult;
	readonly geojsonRun: ComputeResult['geojsonRuns'][number];
	readonly resources: WebGpuComputeResources;
	readonly projection?: ComputeProjectionOptions;
}

export interface WebGpuFinalCountriesPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
	readonly finalCountries: FinalCountryPrecompute;
}

export async function runWebGpuFinalCountriesPass(
	input: WebGpuFinalCountriesPassInput,
): Promise<WebGpuFinalCountriesPassResult> {
	const { timing, value } = await measureAsyncStage(
		'final-countries-precompute',
		'precompute',
		'webgpu',
		async () =>
			computeFinalCountryPrecomputeCpu(
				input.geojsonRun.boundaryPrecompute,
				input.projection
					? {
							start: input.projection.start,
							end: input.projection.end,
							percent: input.projection.percent,
							settings: input.projection.settings,
						}
					: undefined,
			),
	);
	return {
		timing,
		diagnostics: value.diagnostics,
		finalCountries: value,
	};
}
