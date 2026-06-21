import { computeFinalCountryPrecomputeCpu } from '../../../../domain/precompute';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { FinalCountryPrecompute } from '../../../../domain/precompute';
import type { ComputeResult, StageTiming } from '../../../core';
import { measureAsyncStage } from '../../../core/timing';
import type { WebGl2ComputeResources } from '../../types';

/** Input contract for the WebGL2 final-country reference stage. */
export interface WebGl2FinalCountriesPassInput {
	readonly geojsonRun: ComputeResult['geojsonRuns'][number];
}

/** Output contract for the WebGL2 final-country reference stage. */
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
		async () => computeFinalCountryPrecomputeCpu(input.geojsonRun.boundaryPrecompute),
	);
	return {
		timing,
		diagnostics: value.diagnostics,
		finalCountries: value,
	};
}
