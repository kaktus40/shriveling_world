import { computeFinalCountryPrecomputeCpu } from '../../../../domain/precompute';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { FinalCountryPrecompute } from '../../../../domain/precompute';
import type { ComputeResult, StageTiming } from '../../../core';
import { measureAsyncStage } from '../../../core/timing';
import type { ComputeProjectionOptions } from '../../../core/types';
import type { WebGl2ComputeResources } from '../../types';

export interface WebGl2FinalCountriesPassInput {
	readonly gl: WebGL2RenderingContext;
	readonly result: ComputeResult;
	readonly geojsonRun: ComputeResult['geojsonRuns'][number];
	readonly resources: WebGl2ComputeResources;
	readonly projection?: ComputeProjectionOptions;
}

export interface WebGl2FinalCountriesPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
	readonly finalCountries: FinalCountryPrecompute;
}

export async function runWebGl2FinalCountriesPass(
	input: WebGl2FinalCountriesPassInput,
): Promise<WebGl2FinalCountriesPassResult> {
	const { timing, value } = await measureAsyncStage(
		'final-countries-precompute',
		'precompute',
		'webgl2',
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
