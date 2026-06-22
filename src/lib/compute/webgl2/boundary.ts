import type { DatasetDiagnostic } from '../../domain/data';
import type { ComputeResult, StageTiming } from '../core';
import type { ComputeProjectionOptions, ComputeOptions, ComputeStage } from '../core/types';
import type { WebGl2ComputeResources } from './types';
import { runWebGl2BoundaryRaycastPass } from './passes/boundary-algebre';
import { runWebGl2FinalConePass } from './passes/final-cones';
import { runWebGl2FinalCountriesPass } from './passes/final-countries';

/** Runs the WebGL2 boundary and final-cone comparison stages for every GeoJSON result. */
export async function runWebGl2BoundaryStages(
	gl: WebGL2RenderingContext,
	result: ComputeResult,
	geojsonRun: ComputeResult['geojsonRuns'][number],
	resources: WebGl2ComputeResources,
	rawConeRimEcefBuffer: WebGLBuffer | null,
	ciseledConeRimEcefBuffer: WebGLBuffer | null,
	projection?: ComputeProjectionOptions,
	options: ComputeOptions = {},
): Promise<{
	timing: StageTiming;
	extraTimings?: StageTiming[];
	diagnostics: DatasetDiagnostic[];
	finalCountries?: ComputeResult['geojsonRuns'][number]['finalCountries'];
}> {
	const shouldRun = (stage: ComputeStage) => !options.passFilter || options.passFilter.includes(stage);
	const emitProgress = (stage: ComputeStage, detail: string): void => {
		options.onProgress?.({
			stage,
			scope: stage === 'final-cones-precompute' ? 'precompute' : 'precompute',
			profile: 'webgl2',
			status: 'started',
			detail,
		});
	};
	if (!shouldRun('geojson-boundary-raycast')) {
		return {
			timing: {
				stage: 'geojson-boundary-raycast',
				scope: 'precompute',
				profile: 'webgl2',
				startedAtMs: 0,
				endedAtMs: 0,
				durationMs: 0,
			},
			diagnostics: [],
			finalCountries: geojsonRun.finalCountries,
		};
	}

	const boundaryPass = await runWebGl2BoundaryRaycastPass({
		gl,
		result,
		geojsonRun,
		resources,
	});

	let finalCountries = geojsonRun.finalCountries;
	let extraTimings = boundaryPass.extraTimings ? [...boundaryPass.extraTimings] : undefined;
	let diagnostics = [...boundaryPass.diagnostics];
	if (!finalCountries && shouldRun('final-countries-precompute')) {
		emitProgress('final-countries-precompute', 'Preparing WebGL2 final countries sub-pass.');
		const finalCountriesPass = await runWebGl2FinalCountriesPass({
			gl: gl,
			geojsonRun,
			resources,
			projection,
			onProgress: (detail) => {
				options.onProgress?.({
					stage: 'final-countries-precompute',
					scope: 'precompute',
					profile: 'webgl2',
					status: 'started',
					detail,
				});
			},
		});
		finalCountries = finalCountriesPass.finalCountries;
		extraTimings = [...(extraTimings ?? []), finalCountriesPass.timing];
		diagnostics = [...diagnostics, ...finalCountriesPass.diagnostics];
	}

	if (ciseledConeRimEcefBuffer && geojsonRun.finalCones && shouldRun('final-cones-precompute')) {
		emitProgress('final-cones-precompute', 'Preparing WebGL2 final cones sub-pass.');
		const finalPass = await runWebGl2FinalConePass({
			gl,
			result,
			geojsonRun,
			rawConeRimEcefBuffer: rawConeRimEcefBuffer ?? (() => {
				throw new Error('WebGL2 raw cone rim buffer unavailable');
			})(),
			ciseledConeRimEcefBuffer,
			townBoundaryAngularBuffer: boundaryPass.townBoundaryAngularBuffer ?? (() => {
				throw new Error('WebGL2 boundary angular buffer unavailable');
			})(),
			townBoundaryEcefBuffer: boundaryPass.townBoundaryEcefBuffer ?? (() => {
				throw new Error('WebGL2 boundary ecef buffer unavailable');
			})(),
			resources,
			projectionStart: projection?.start,
			projectionEnd: projection?.end,
			projectionPercent: projection?.percent,
			projectionStartSettings: projection?.startSettings ?? projection?.settings,
			projectionEndSettings: projection?.endSettings ?? projection?.settings,
			onProgress: (detail) => {
				options.onProgress?.({
					stage: 'final-cones-precompute',
					scope: 'precompute',
					profile: 'webgl2',
					status: 'started',
					detail,
				});
			},
		});
		return {
			timing: boundaryPass.timing,
			extraTimings: [...(extraTimings ?? []), finalPass.timing],
			diagnostics: [...diagnostics, ...finalPass.diagnostics],
			finalCountries,
		};
	}

	return {
		...boundaryPass,
		extraTimings,
		diagnostics,
		finalCountries,
	};
}
