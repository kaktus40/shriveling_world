import { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { ComputeBindingMapping } from '@babylonjs/core/Engines/Extensions/engine.computeShader.pure';
import { ReplayCoordinator } from '$lib/compute/core/replay-coordinator';
import { WGPU_CONTRACTS, WGL2_CONTRACTS } from '../gpu/manifests';
import type { PreparedDatasetWithTimeline } from '$lib/domain/dataset';
import type { AnnualCurveCacheEntry } from '$lib/domain/topology';
import { readCityPositionEcef } from '$lib/domain/topology/static-town/pair-metrics';
import { buildCurveUniformBlock } from '$lib/compute/shared/final-curve-geometry';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import type { CurveSettings } from '$lib/application/app/curve-settings';
import curveFinalWebGpuShaderSource from '$lib/compute/kernels/final-curves/webgpu.wgsl?raw';
import curveFinalWebGl2FragmentSource from '$lib/compute/kernels/final-curves/webgl2-fragment.frag?raw';
import projectionWebGl2ShaderSource from '$lib/compute/kernels/shared/projection/webgl2.glsl?raw';
import sharedProjectionWebGpuShaderSource from '$lib/compute/kernels/shared/projection/webgpu.wgsl?raw';
import {
	composeWebGl2FragmentShaderSource,
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2FramebufferForTexture,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2VertexArray,
	readBackWebGl2Float32Texture,
	stripWebGl2VersionDirective,
	bindWebGl2TextureSamplers,
	type WebGl2TextureSamplerBinding,
	WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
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
	readonly speedRatio?: Float32Array;
}

export type CurveComputeDispatchResult = Float32Array;

export interface CurveComputeKernel {
	readonly profile: 'webgl2' | 'webgpu';
	prepare(preparedDataset: PreparedDatasetWithTimeline, year: number | null, annualCacheEntry?: AnnualCurveCacheEntry | null, cityMatrices?: Float32Array): CurveComputeContext | null;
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

function buildCompactCurveControls(preparedDataset: PreparedDatasetWithTimeline, activeEdges: readonly CurveEdge[], cityMatrices?: Float32Array): Float32Array {
	const curveControls = new Float32Array(activeEdges.length * 16);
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
		const originPosition = cityMatrices
			? readCityPositionEcef(cityMatrices, originCityIndex)
			: sphericalToCartesian(origin.longitudeRadians, origin.latitudeRadians, EARTH_RADIUS_METERS);
		const destinationPosition = cityMatrices
			? readCityPositionEcef(cityMatrices, destinationCityIndex)
			: sphericalToCartesian(destination.longitudeRadians, destination.latitudeRadians, EARTH_RADIUS_METERS);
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
		speedRatio: annualCacheEntry.speedRatio,
	};
}

function buildCurveTexturePayload(curveControls: Float32Array): Float32Array {
	return curveControls;
}

export class WebGpuCurveComputeBackend implements CurveComputeKernel {
	readonly profile = 'webgpu' as const;

	private readonly pipelineCache = new Map<string, ComputeShader>();
	private cachedCurveControls: StorageBuffer | null = null;
	private cachedCurveControlsSize = 0;
	private cachedUniforms: StorageBuffer | null = null;
	private cachedSpeedRatio: StorageBuffer | null = null;
	private cachedSpeedRatioSize = 0;
	private cachedOutput: StorageBuffer | null = null;
	private cachedOutputSize = 0;

	constructor(private readonly engine: WebGPUEngine) {}

	disposeResources(): void {
		for (const shader of this.pipelineCache.values()) {
			(shader as { dispose?: () => void }).dispose?.();
		}
		this.pipelineCache.clear();
		this.cachedCurveControls?.dispose();
		this.cachedCurveControls = null;
		this.cachedUniforms?.dispose();
		this.cachedUniforms = null;
		this.cachedSpeedRatio?.dispose();
		this.cachedSpeedRatio = null;
		this.cachedOutput?.dispose();
		this.cachedOutput = null;
	}

	prepare(preparedDataset: PreparedDatasetWithTimeline, year: number | null, annualCacheEntry?: AnnualCurveCacheEntry | null, cityMatrices?: Float32Array): CurveComputeContext | null {
		if (preparedDataset.edges.length === 0) {
			return null;
		}
		if (annualCacheEntry) {
			return buildCurveContextFromAnnualCache(annualCacheEntry);
		}
		const activeEdges = buildActiveCurveEdges(preparedDataset, year);
		const curveControls = buildCompactCurveControls(preparedDataset, activeEdges, cityMatrices);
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
		const flagsRO = Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ;
		const flagsRW = Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE;
		const flagsWO = Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE;

		const controlsSize = context.curveControls.byteLength;
		if (!this.cachedCurveControls || this.cachedCurveControlsSize < controlsSize) {
			this.cachedCurveControls?.dispose();
			this.cachedCurveControls = new StorageBuffer(this.engine, controlsSize, flagsRO, 'curve-controls');
			this.cachedCurveControlsSize = controlsSize;
		}
		this.cachedCurveControls.update(context.curveControls);

		if (!this.cachedUniforms) {
			this.cachedUniforms = new StorageBuffer(this.engine, 24 * Float32Array.BYTES_PER_ELEMENT, flagsWO, 'curve-uniforms');
		}
		this.cachedUniforms.update(buildCurveUniformBlock({
			curveCount: context.curveCount,
			pointsPerCurve: Math.max(5, Math.min(360, Math.round(input.pointsPerCurve))),
			roadAlpha: input.roadAlpha,
			projectionStart: input.projectionStart,
			projectionEnd: input.projectionEnd,
			projectionPercent: input.projectionPercent,
			projectionStartSettings: input.projectionStartSettings,
			projectionEndSettings: input.projectionEndSettings,
		}));

		const speedRatioPayload = (context.speedRatio && context.speedRatio.length > 0)
			? context.speedRatio
			: new Float32Array([1.0]);
		const speedRatioSize = speedRatioPayload.byteLength;
		if (!this.cachedSpeedRatio || this.cachedSpeedRatioSize < speedRatioSize) {
			this.cachedSpeedRatio?.dispose();
			this.cachedSpeedRatio = new StorageBuffer(this.engine, speedRatioSize, flagsRO, 'speed-ratio');
			this.cachedSpeedRatioSize = speedRatioSize;
		}
		this.cachedSpeedRatio.update(speedRatioPayload);

		const outputSize = totalSamples * 4 * Float32Array.BYTES_PER_ELEMENT;
		if (!this.cachedOutput || this.cachedOutputSize < outputSize) {
			this.cachedOutput?.dispose();
			this.cachedOutput = new StorageBuffer(this.engine, outputSize, flagsRW, 'curve-output');
			this.cachedOutputSize = outputSize;
		}

		const bindingsMapping: Record<string, { group: number; binding: number }> = {
			curve_controls: { group: 0, binding: WGPU_CONTRACTS.FINAL_CURVES.curve_controls },
			uniforms: { group: 0, binding: WGPU_CONTRACTS.FINAL_CURVES.uniforms },
			speed_ratio: { group: 0, binding: WGPU_CONTRACTS.FINAL_CURVES.speed_ratio },
			output_positions: { group: 0, binding: WGPU_CONTRACTS.FINAL_CURVES.output_positions },
		};

		const computeShader = this.createComputeShader({
			name: 'final-curves',
			wgsl: [sharedProjectionWebGpuShaderSource, curveFinalWebGpuShaderSource].join('\n'),
			bindingsMapping,
		});

		computeShader.setStorageBuffer('curve_controls', this.cachedCurveControls);
		computeShader.setStorageBuffer('uniforms', this.cachedUniforms);
		computeShader.setStorageBuffer('speed_ratio', this.cachedSpeedRatio);
		computeShader.setStorageBuffer('output_positions', this.cachedOutput);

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
				const read = await this.cachedOutput!.read(0, outputSize, undefined, true);
				return new Float32Array(read.buffer.slice(read.byteOffset, read.byteOffset + read.byteLength));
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

	prepare(preparedDataset: PreparedDatasetWithTimeline, year: number | null, annualCacheEntry?: AnnualCurveCacheEntry | null, cityMatrices?: Float32Array): CurveComputeContext | null {
		if (preparedDataset.edges.length === 0) {
			return null;
		}
		if (annualCacheEntry) {
			return buildCurveContextFromAnnualCache(annualCacheEntry);
		}
		const activeEdges = buildActiveCurveEdges(preparedDataset, year);
		return {
			curveCount: activeEdges.length,
			curveControls: buildCompactCurveControls(preparedDataset, activeEdges, cityMatrices),
		};
	}

	dispose(_context: CurveComputeContext): void {
		// No persistent resources in the curve compute context.
	}

	async dispatch(context: CurveComputeContext, input: CurveComputeDispatchInput): Promise<Float32Array> {
		return this.executeDispatch(context, input);
	}

	private async executeDispatch(context: CurveComputeContext, input: CurveComputeDispatchInput): Promise<Float32Array> {
		const gl = this.gl;
		const pointsPerCurve = Math.max(5, Math.min(360, Math.round(input.pointsPerCurve)));
		const totalSamples = context.curveCount * pointsPerCurve;

		const fragSrc = composeWebGl2FragmentShaderSource(
			projectionWebGl2ShaderSource,
			stripWebGl2VersionDirective(curveFinalWebGl2FragmentSource),
		);
		const vertSrc = composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE);
		const program = createWebGl2Program(gl, vertSrc, fragSrc);
		const quadBuffer = createWebGl2FullscreenQuadBuffer(gl);
		const vertexArray = createWebGl2VertexArray(gl);

		const curveControlsTexture = gl.createTexture();
		if (!curveControlsTexture) throw new Error('WebGL2: failed to create curve controls texture');

		const speedRatioPayload = (context.speedRatio && context.speedRatio.length > 0)
			? context.speedRatio
			: new Float32Array(context.curveCount).fill(1.0);
		const speedRatioTexture = gl.createTexture();
		if (!speedRatioTexture) throw new Error('WebGL2: failed to create speed ratio texture');
		gl.bindTexture(gl.TEXTURE_2D, speedRatioTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, context.curveCount, 1, 0, gl.RED, gl.FLOAT, speedRatioPayload);
		gl.bindTexture(gl.TEXTURE_2D, null);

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

		const outputTexture = createWebGl2Texture2D(gl, gl.RGBA32F, pointsPerCurve, context.curveCount, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		const outputFramebuffer = createWebGl2FramebufferForTexture(gl, outputTexture);

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTexture2D = gl.getParameter(gl.TEXTURE_BINDING_2D);
		const savedActiveTexture = gl.getParameter(gl.ACTIVE_TEXTURE);

		try {
			gl.useProgram(program);

			const uCurveControls = gl.getUniformLocation(program, 'u_curveControls');
			const uSpeedRatio = gl.getUniformLocation(program, 'u_speedRatio');
			const uUniforms = gl.getUniformLocation(program, 'u_uniforms');
			const uProjection = gl.getUniformLocation(program, 'u_projection');
			const uProjectionSettingsStartA = gl.getUniformLocation(program, 'u_projection_settings_start_a');
			const uProjectionSettingsStartB = gl.getUniformLocation(program, 'u_projection_settings_start_b');
			const uProjectionSettingsEndA = gl.getUniformLocation(program, 'u_projection_settings_end_a');
			const uProjectionSettingsEndB = gl.getUniformLocation(program, 'u_projection_settings_end_b');

			const C = WGL2_CONTRACTS.FINAL_CURVES;
			const textureBindings: WebGl2TextureSamplerBinding[] = [
				{ unit: C.curve_controls_unit, texture: curveControlsTexture, uniformLocation: uCurveControls! },
				{ unit: C.speed_ratio_unit, texture: speedRatioTexture, uniformLocation: uSpeedRatio! },
			];
			bindWebGl2TextureSamplers(gl, textureBindings);
			gl.uniform4fv(uUniforms, uniformBlock.subarray(0, 4));
			gl.uniform4fv(uProjection, uniformBlock.subarray(4, 8));
			gl.uniform4fv(uProjectionSettingsStartA, uniformBlock.subarray(8, 12));
			gl.uniform4fv(uProjectionSettingsStartB, uniformBlock.subarray(12, 16));
			gl.uniform4fv(uProjectionSettingsEndA, uniformBlock.subarray(16, 20));
			gl.uniform4fv(uProjectionSettingsEndB, uniformBlock.subarray(20, 24));

			gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
			gl.viewport(0, 0, pointsPerCurve, context.curveCount);
			gl.bindVertexArray(vertexArray);
			gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
			gl.bindVertexArray(null);
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);

			const output = readBackWebGl2Float32Texture(gl, outputFramebuffer, 0, pointsPerCurve, context.curveCount);

			gl.useProgram(savedProgram as WebGLProgram | null);
			gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);
			gl.bindTexture(gl.TEXTURE_2D, savedTexture2D as WebGLTexture | null);
			gl.activeTexture(savedActiveTexture as number);

			gl.deleteTexture(curveControlsTexture);
			gl.deleteTexture(speedRatioTexture);
			gl.deleteTexture(outputTexture);
			gl.deleteFramebuffer(outputFramebuffer);
			gl.deleteProgram(program);
			gl.deleteBuffer(quadBuffer);
			gl.deleteVertexArray(vertexArray);

			return output;
		} catch (e) {
			gl.useProgram(savedProgram as WebGLProgram | null);
			gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);
			gl.bindTexture(gl.TEXTURE_2D, savedTexture2D as WebGLTexture | null);
			gl.activeTexture(savedActiveTexture as number);

			gl.deleteTexture(curveControlsTexture);
			gl.deleteTexture(speedRatioTexture);
			gl.deleteTexture(outputTexture);
			gl.deleteFramebuffer(outputFramebuffer);
			gl.deleteProgram(program);
			gl.deleteBuffer(quadBuffer);
			gl.deleteVertexArray(vertexArray);

			throw e;
		}
	}
}
