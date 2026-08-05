import { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { ComputeBindingMapping } from '@babylonjs/core/Engines/Extensions/engine.computeShader.pure';
import { ReplayCoordinator } from '$lib/compute/core/replay-coordinator';
import { WGPU_CONTRACTS } from '../gpu/manifests';
import type { PreparedDatasetWithTimeline } from '$lib/domain/data';
import type { AnnualCurveCacheEntry } from '$lib/domain/precompute';
import { buildCurveUniformBlock } from '$lib/compute/shared/final-curve-geometry';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import type { CurveSettings } from '$lib/application/app/curve-settings';
import curveFinalWebGpuShaderSource from '$lib/compute/kernels/final-curves/webgpu.wgsl?raw';
import curveFinalWebGl2VertexSource from '$lib/compute/kernels/final-curves/webgl2.vert?raw';
import projectionWebGl2ShaderSource from '$lib/compute/kernels/shared/projection/webgl2.glsl?raw';
import sharedProjectionWebGpuShaderSource from '$lib/compute/kernels/shared/projection/webgpu.wgsl?raw';
import {
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2Program,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';

import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

const EARTH_RADIUS_METERS = 6_371_000;

function sphericalToCartesian(longitudeRadians: number, latitudeRadians: number, radius: number): [number, number, number] {
	const cosLatitude = Math.cos(latitudeRadians);
	return [
		radius * cosLatitude * Math.cos(longitudeRadians),
		radius * Math.sin(latitudeRadians),
		radius * cosLatitude * Math.sin(longitudeRadians),
	];
}

function midpointOnSphere(
	left: [number, number, number],
	right: [number, number, number],
	fallback: [number, number, number],
): [number, number, number] {
	const sumX = left[0] + right[0];
	const sumY = left[1] + right[1];
	const sumZ = left[2] + right[2];
	const length = Math.hypot(sumX, sumY, sumZ);
	if (length === 0) {
		return fallback;
	}
	const scale = EARTH_RADIUS_METERS / length;
	return [sumX * scale, sumY * scale, sumZ * scale];
}

export interface CurveComputeDispatchInput {
	readonly year: number | null;
	readonly roadAlpha: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly pointsPerCurve: number;
	readonly curveSettings: CurveSettings;
}

export interface CurveComputeContext {
	readonly curveCount: number;
	readonly curveControls: Float32Array;
}

export type CurveComputeDispatchResult = Float32Array;

export interface CurveComputeKernel {
	readonly profile: 'webgl2' | 'webgpu';
	prepare(preparedDataset: PreparedDatasetWithTimeline, year: number | null, annualCacheEntry?: AnnualCurveCacheEntry | null): CurveComputeContext | null;
	dispatch(context: CurveComputeContext, input: CurveComputeDispatchInput): Promise<CurveComputeDispatchResult>;
	dispose(context: CurveComputeContext): void;
	disposeResources?(): void;
}

function edgeIsActive(edge: { readonly eYearBegin?: number; readonly eYearEnd?: number }, year: number | null): boolean {
	if (year === null) return true;
	if (edge.eYearBegin !== undefined && year < edge.eYearBegin) return false;
	if (edge.eYearEnd !== undefined && year > edge.eYearEnd) return false;
	return true;
}

type CurveEdge = {
	readonly originCityIndex: number;
	readonly destinationCityIndex: number;
};

function buildActiveCurveEdges(preparedDataset: PreparedDatasetWithTimeline, year: number | null): CurveEdge[] {
	if (preparedDataset.scientificDataset) {
		const terrestrialModeCodes = new Set(
			preparedDataset.scientificDataset.transportModes.filter((mode) => mode.terrestrial).map((mode) => mode.code),
		);
		return preparedDataset.scientificDataset.transportNetwork
			.filter((edge) => edgeIsActive(edge, year))
			.filter((edge) => !terrestrialModeCodes.has(edge.transportModeCode))
			.map((edge) => ({
				originCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeOri)) ?? -1,
				destinationCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeDes)) ?? -1,
			}))
			.filter((edge) => edge.originCityIndex >= 0 && edge.destinationCityIndex >= 0);
	}
	return preparedDataset.edges.map((edge) => ({
		originCityIndex: edge.originCityIndex,
		destinationCityIndex: edge.destinationCityIndex,
	}));
}

function buildCompactCurveControls(preparedDataset: PreparedDatasetWithTimeline, activeEdges: readonly CurveEdge[]): Float32Array {
	const curveControls = new Float32Array(activeEdges.length * 16);
	const cityRadius = EARTH_RADIUS_METERS;
	for (let edgeIndex = 0; edgeIndex < activeEdges.length; edgeIndex += 1) {
		const edge = activeEdges[edgeIndex];
		const controlOffset = edgeIndex * 16;
		const originCityIndex = edge.originCityIndex;
		const destinationCityIndex = edge.destinationCityIndex;
		const origin = preparedDataset.cities[originCityIndex];
		const destination = preparedDataset.cities[destinationCityIndex];
		if (!origin || !destination) {
			continue;
		}
		const originPosition = sphericalToCartesian(origin.longitudeRadians, origin.latitudeRadians, cityRadius);
		const destinationPosition = sphericalToCartesian(destination.longitudeRadians, destination.latitudeRadians, cityRadius);
		const midpoint = originCityIndex === destinationCityIndex
			? originPosition
			: midpointOnSphere(originPosition, destinationPosition, originPosition);
		const pointP = originCityIndex === destinationCityIndex
			? originPosition
			: midpointOnSphere(originPosition, midpoint, originPosition);
		const pointQ = originCityIndex === destinationCityIndex
			? destinationPosition
			: midpointOnSphere(midpoint, destinationPosition, destinationPosition);
		curveControls.set([...originPosition, 1, ...pointP, 1, ...pointQ, 1, ...destinationPosition, 1], controlOffset);
	}
	return curveControls;
}

function buildCurveContextFromAnnualCache(annualCacheEntry: AnnualCurveCacheEntry): CurveComputeContext {
	return {
		curveCount: annualCacheEntry.curveControlPointsEcef.length / 16,
		curveControls: annualCacheEntry.curveControlPointsEcef,
	};
}

function buildCurveTexturePayload(curveControls: Float32Array): Float32Array {
	return curveControls;
}

export class WebGpuCurveComputeBackend implements CurveComputeKernel {
	readonly profile = 'webgpu' as const;

	private readonly pipelineCache = new Map<string, ComputeShader>();

	constructor(private readonly engine: WebGPUEngine) {}

	disposeResources(): void {
		for (const shader of this.pipelineCache.values()) {
			(shader as { dispose?: () => void }).dispose?.();
		}
		this.pipelineCache.clear();
	}

	prepare(preparedDataset: PreparedDatasetWithTimeline, year: number | null, annualCacheEntry?: AnnualCurveCacheEntry | null): CurveComputeContext | null {
		if (preparedDataset.edges.length === 0) {
			return null;
		}
		if (annualCacheEntry) {
			return buildCurveContextFromAnnualCache(annualCacheEntry);
		}
		const activeEdges = buildActiveCurveEdges(preparedDataset, year);
		const curveControls = buildCompactCurveControls(preparedDataset, activeEdges);
		return {
			curveCount: activeEdges.length,
			curveControls,
		};
	}

	dispose(_context: CurveComputeContext): void {
		// Context owns no persistent GPU resources; dispatch allocates per replay.
	}

	dispatch(context: CurveComputeContext, input: CurveComputeDispatchInput): Promise<Float32Array> {
		const totalSamples = context.curveCount * Math.max(5, Math.min(360, Math.round(input.pointsPerCurve)));
		const curveControlsStorage = new StorageBuffer(
			this.engine,
			context.curveControls.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'curve-controls',
		);
		curveControlsStorage.update(buildCurveTexturePayload(context.curveControls));

		const uniformStorage = new StorageBuffer(
			this.engine,
			24 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'curve-uniforms',
		);
		uniformStorage.update(buildCurveUniformBlock({
			curveCount: context.curveCount,
			pointsPerCurve: Math.max(5, Math.min(360, Math.round(input.pointsPerCurve))),
			roadAlpha: input.roadAlpha,
			projectionStart: input.projectionStart,
			projectionEnd: input.projectionEnd,
			projectionPercent: input.projectionPercent,
			projectionStartSettings: input.projectionStartSettings,
			projectionEndSettings: input.projectionEndSettings,
		}));

		const outputStorage = new StorageBuffer(
			this.engine,
			totalSamples * 4 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'curve-output',
		);

		const computeShader = this.createComputeShader({
			name: 'final-curves',
			wgsl: [sharedProjectionWebGpuShaderSource, curveFinalWebGpuShaderSource].join('\n'),
			bindingsMapping: {
				curve_controls: { group: 0, binding: WGPU_CONTRACTS.FINAL_CURVES.curve_controls },
				uniforms: { group: 0, binding: WGPU_CONTRACTS.FINAL_CURVES.uniforms },
				output_positions: { group: 0, binding: WGPU_CONTRACTS.FINAL_CURVES.output_positions },
			},
		});

		computeShader.setStorageBuffer('curve_controls', curveControlsStorage);
		computeShader.setStorageBuffer('uniforms', uniformStorage);
		computeShader.setStorageBuffer('output_positions', outputStorage);

		const dispatchPromise = computeShader.isReady()
			? Promise.resolve()
			: new Promise<void>((resolve, reject) => {
				let settled = false;
				const done = () => { if (!settled) { settled = true; resolve(); } };
				computeShader.onCompiled = () => {
					computeShader.onCompiled = null;
					done();
				};
				computeShader.onError = (_effect, errors) => {
					computeShader.onError = null;
					if (!settled) {
						settled = true;
						reject(new Error(errors ?? 'Curve compute shader compilation failed'));
					}
				};
				const poll = () => {
					if (settled) return;
					if (computeShader.isReady()) { done(); return; }
					setTimeout(poll, 0);
				};
				setTimeout(poll, 0);
			});

		return dispatchPromise
			.then(async () => {
				if (!computeShader.dispatch(Math.max(Math.ceil(totalSamples / 64), 1), 1, 1)) {
					throw new Error('WebGPU final-curves dispatch failed');
				}
				const read = await outputStorage.read(0, totalSamples * 4 * Float32Array.BYTES_PER_ELEMENT, undefined, true);
				return new Float32Array(read.buffer.slice(read.byteOffset, read.byteOffset + read.byteLength));
			})
			.finally(() => {
				curveControlsStorage.dispose();
				uniformStorage.dispose();
				outputStorage.dispose();
			});
	}

	private createComputeShader(descriptor: { name: string; wgsl: string; bindingsMapping: ComputeBindingMapping }): ComputeShader {
		const cached = this.pipelineCache.get(descriptor.wgsl);
		if (cached) return cached;
		const cs = new ComputeShader(
			descriptor.name,
			this.engine,
			{ computeSource: descriptor.wgsl },
			{ bindingsMapping: descriptor.bindingsMapping, entryPoint: 'main' },
		);
		this.pipelineCache.set(descriptor.wgsl, cs);
		return cs;
	}
}

export class WebGl2CurveComputeBackend implements CurveComputeKernel {
	readonly profile = 'webgl2' as const;

	constructor(private readonly engine: AbstractEngine, private readonly gl: WebGL2RenderingContext) {}

	prepare(preparedDataset: PreparedDatasetWithTimeline, year: number | null, annualCacheEntry?: AnnualCurveCacheEntry | null): CurveComputeContext | null {
		if (preparedDataset.edges.length === 0) {
			return null;
		}
		if (annualCacheEntry) {
			return buildCurveContextFromAnnualCache(annualCacheEntry);
		}
		const activeEdges = buildActiveCurveEdges(preparedDataset, year);
		return {
			curveCount: activeEdges.length,
			curveControls: buildCompactCurveControls(preparedDataset, activeEdges),
		};
	}

	dispose(_context: CurveComputeContext): void {
		// No persistent resources in the curve compute context.
	}

	async dispatch(context: CurveComputeContext, input: CurveComputeDispatchInput): Promise<Float32Array> {
		return this.coordinator.request({ context, input });
	}

	private async executeDispatch(context: CurveComputeContext, input: CurveComputeDispatchInput): Promise<Float32Array> {
		const gl = this.gl;
		const pointsPerCurve = Math.max(5, Math.min(360, Math.round(input.pointsPerCurve)));
		const totalSamples = context.curveCount * pointsPerCurve;
		const curveControlsTexture = gl.createTexture();
		if (!curveControlsTexture) throw new Error('WebGL2: failed to create curve controls texture');
		const outputBuffer = gl.createBuffer();
		if (!outputBuffer) throw new Error('WebGL2: failed to create curve output buffer');

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			projectionWebGl2ShaderSource,
			stripWebGl2VersionDirective(curveFinalWebGl2VertexSource),
		);
		const program = createWebGl2Program(gl, vertexSource, `#version 300 es\nprecision highp float;\nvoid main() { discard; }`, ['outProjected']);
		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create curve VAO');
		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create curve TF');

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);
		const savedTexture2D = gl.getParameter(gl.TEXTURE_BINDING_2D);
		const savedActiveTexture = gl.getParameter(gl.ACTIVE_TEXTURE);

		const uniformBlock = buildCurveUniformBlock({
			curveCount: context.curveCount,
			pointsPerCurve,
			roadAlpha: input.roadAlpha,
			projectionStart: input.projectionStart,
			projectionEnd: input.projectionEnd,
			projectionPercent: input.projectionPercent,
			projectionStartSettings: input.projectionStartSettings,
			projectionEndSettings: input.projectionEndSettings,
		});

		gl.bindTexture(gl.TEXTURE_2D, curveControlsTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, context.curveCount, 0, gl.RGBA, gl.FLOAT, buildCurveTexturePayload(context.curveControls));
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, totalSamples * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW);
		gl.bindBuffer(gl.ARRAY_BUFFER, null);

		gl.bindVertexArray(vertexArray);
		gl.useProgram(program);
		const uniforms = {
			inputVertices: gl.getUniformLocation(program, 'u_inputVertices'),
			uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			projection: gl.getUniformLocation(program, 'u_projection'),
			projectionSettingsStartA: gl.getUniformLocation(program, 'u_projection_settings_start_a'),
			projectionSettingsStartB: gl.getUniformLocation(program, 'u_projection_settings_start_b'),
			projectionSettingsEndA: gl.getUniformLocation(program, 'u_projection_settings_end_a'),
			projectionSettingsEndB: gl.getUniformLocation(program, 'u_projection_settings_end_b'),
		};
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, curveControlsTexture);
		gl.uniform1i(gl.getUniformLocation(program, 'u_curveControls'), 0);
		gl.uniform4fv(uniforms.uniforms, uniformBlock.subarray(0, 4));
		gl.uniform4fv(uniforms.projection, uniformBlock.subarray(4, 8));
		gl.uniform4fv(uniforms.projectionSettingsStartA, uniformBlock.subarray(8, 12));
		gl.uniform4fv(uniforms.projectionSettingsStartB, uniformBlock.subarray(12, 16));
		gl.uniform4fv(uniforms.projectionSettingsEndA, uniformBlock.subarray(16, 20));
		gl.uniform4fv(uniforms.projectionSettingsEndB, uniformBlock.subarray(20, 24));

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);
		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, totalSamples);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		const output = new Float32Array(totalSamples * 4);
		gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
		gl.getBufferSubData(gl.ARRAY_BUFFER, 0, output);
		gl.bindBuffer(gl.ARRAY_BUFFER, null);

		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);
		gl.bindTexture(gl.TEXTURE_2D, savedTexture2D as WebGLTexture | null);
		gl.activeTexture(savedActiveTexture as number);

		gl.deleteTransformFeedback(transformFeedback);
		gl.deleteVertexArray(vertexArray);
		gl.deleteBuffer(outputBuffer);
		gl.deleteTexture(curveControlsTexture);
		gl.deleteProgram(program);

		return output;
	}
}
