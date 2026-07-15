import { computeStaticTownPrecomputeCpu } from '$lib/domain/precompute';
import staticTownWebGl2VertexSource from '$lib/compute/kernels/static-town/webgl2.vert?raw';
import {
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2Buffer,
	createWebGl2FloatTexture2D,
	createWebGl2Program,
	createWebGl2VertexArray,
	readBackWebGl2Float32Buffer,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';
import { createStaticTownParityFixture, countMismatches, maxDelta, type StaticTownParityResult } from './static-town-parity-common';

const FLOAT_TOLERANCE = 1.25;
const ANGLE_TOLERANCE = 1e-4;
const TWO_PI = Math.PI * 2;
const TF_MINIMAL_FRAGMENT = `#version 300 es
precision highp float;
void main() { discard; }
`;

const CITY_PASS_VARYINGS = ['outCityMatrix0', 'outCityMatrix1', 'outCityMatrix2', 'outCityMatrix3', 'outPairInvariant'] as const;
const CURVE_PASS_VARYINGS = ['outCurveA', 'outCurveP', 'outCurveQ', 'outCurveB'] as const;

function createInterleavedProgram(gl: WebGL2RenderingContext, varyings: readonly string[]): WebGLProgram {
	return createWebGl2Program(
		gl,
		composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(staticTownWebGl2VertexSource)),
		TF_MINIMAL_FRAGMENT,
		varyings,
		gl.INTERLEAVED_ATTRIBS,
	);
}

function readInterleavedFloatPass(gl: WebGL2RenderingContext, buffer: WebGLBuffer, floatCount: number): Float32Array {
	return readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, buffer, floatCount);
}

function composeCityMatrices(interleaved: Float32Array, cityCount: number): Float32Array {
	const result = new Float32Array(cityCount * 16);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const sourceOffset = cityIndex * 20;
		const targetOffset = cityIndex * 16;
		result.set(interleaved.subarray(sourceOffset + 0, sourceOffset + 4), targetOffset + 0);
		result.set(interleaved.subarray(sourceOffset + 4, sourceOffset + 8), targetOffset + 4);
		result.set(interleaved.subarray(sourceOffset + 8, sourceOffset + 12), targetOffset + 8);
		result.set(interleaved.subarray(sourceOffset + 12, sourceOffset + 16), targetOffset + 12);
	}
	return result;
}

function composePairInvariants(interleaved: Float32Array, pairCount: number): Float32Array {
	const result = new Float32Array(pairCount * 4);
	for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
		result.set(interleaved.subarray(pairIndex * 20 + 16, pairIndex * 20 + 20), pairIndex * 4);
	}
	return result;
}

function composeCurveControls(interleaved: Float32Array, pairCount: number): Float32Array {
	const result = new Float32Array(pairCount * 16);
	for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
		const sourceOffset = pairIndex * 16;
		const targetOffset = pairIndex * 16;
		result.set(interleaved.subarray(sourceOffset + 0, sourceOffset + 4), targetOffset + 0);
		result.set(interleaved.subarray(sourceOffset + 4, sourceOffset + 8), targetOffset + 4);
		result.set(interleaved.subarray(sourceOffset + 8, sourceOffset + 12), targetOffset + 8);
		result.set(interleaved.subarray(sourceOffset + 12, sourceOffset + 16), targetOffset + 12);
	}
	return result;
}

function deriveSectors(pairInvariants: Float32Array, sectorCount: number): Uint32Array {
	const sectors = new Uint32Array(pairInvariants.length / 4);
	for (let pairIndex = 0; pairIndex < sectors.length; pairIndex += 1) {
		const azimuth = pairInvariants[pairIndex * 4] ?? 0;
		sectors[pairIndex] = Math.min(sectorCount - 1, Math.floor((azimuth * sectorCount) / TWO_PI));
	}
	return sectors;
}

export async function runStaticTownWebGl2ParityProof(): Promise<StaticTownParityResult> {
	const phases: Record<string, unknown> = {};
	try {
		const canvas = document.createElement('canvas');
		const gl = canvas.getContext('webgl2');
		if (!gl) return { success: false, skipped: true, error: 'WebGL2 unavailable', phases };

		const prepared = createStaticTownParityFixture();
		const cityCount = prepared.cities.length;
		const sectorCount = 4;
		const pairCount = cityCount * cityCount;
		const cpu = computeStaticTownPrecomputeCpu(prepared, { sectorCount, neighborLimit: 2 });

		const cityLonLat = new Float32Array(cityCount * 4);
		for (const city of prepared.cities) {
			const offset = city.cityIndex * 4;
			cityLonLat[offset + 0] = city.longitudeRadians;
			cityLonLat[offset + 1] = city.latitudeRadians;
		}
		const cityLonLatTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, 1, cityLonLat);
		const cityProgram = createInterleavedProgram(gl, CITY_PASS_VARYINGS);
		const curveProgram = createInterleavedProgram(gl, CURVE_PASS_VARYINGS);
		phases.pipelineReady = 'yes';

		const vertexArray = createWebGl2VertexArray(gl);
		const cityTransformFeedback = gl.createTransformFeedback();
		const curveTransformFeedback = gl.createTransformFeedback();
		if (!cityTransformFeedback || !curveTransformFeedback) throw new Error('WebGL2: failed to create transform feedback');

		const cityPassBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_COPY, new Float32Array(pairCount * 20));
		const curvePassBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_COPY, new Float32Array(pairCount * 16));

		const uniforms = gl.getUniformLocation(cityProgram, 'u_uniforms');
		const cityLonLatLocation = gl.getUniformLocation(cityProgram, 'u_cityLonLat');
		if (!uniforms || !cityLonLatLocation) {
			throw new Error('WebGL2: missing static-town uniforms');
		}
		gl.useProgram(cityProgram);
		gl.uniform4f(uniforms, cityCount, 6_371_000, sectorCount, 0);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, cityLonLatTexture);
		gl.uniform1i(cityLonLatLocation, 0);

		gl.bindVertexArray(vertexArray);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, cityTransformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, cityPassBuffer);
		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.useProgram(cityProgram);
		gl.drawArrays(gl.POINTS, 0, pairCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);

		const cityPass = readInterleavedFloatPass(gl, cityPassBuffer, pairCount * 20);
		const gpuMatrices = composeCityMatrices(cityPass, cityCount);
		const gpuInvariants = composePairInvariants(cityPass, pairCount);
		const gpuSectors = deriveSectors(gpuInvariants, sectorCount);

		const curveUniforms = gl.getUniformLocation(curveProgram, 'u_uniforms');
		const curveCityLonLatLocation = gl.getUniformLocation(curveProgram, 'u_cityLonLat');
		if (!curveUniforms || !curveCityLonLatLocation) {
			throw new Error('WebGL2: missing static-town curve uniforms');
		}
		gl.useProgram(curveProgram);
		gl.uniform4f(curveUniforms, cityCount, 6_371_000, sectorCount, 0);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, cityLonLatTexture);
		gl.uniform1i(curveCityLonLatLocation, 0);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, curveTransformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, curvePassBuffer);
		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.useProgram(curveProgram);
		gl.drawArrays(gl.POINTS, 0, pairCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		gl.bindVertexArray(null);

		const curvePass = readInterleavedFloatPass(gl, curvePassBuffer, pairCount * 16);
		const gpuCurves = composeCurveControls(curvePass, pairCount);
		phases.readbackDone = 'yes';

		const result = {
			success:
				maxDelta(gpuMatrices, cpu.cityNed2EcefMatrices) <= FLOAT_TOLERANCE &&
				maxDelta(gpuInvariants, cpu.cityPairInvariants) <= ANGLE_TOLERANCE &&
				maxDelta(gpuCurves, cpu.cityPairCurveControlsEcef) <= FLOAT_TOLERANCE &&
				countMismatches(gpuSectors, cpu.cityPairSectorIndexes) === 0,
			phases,
			maxMatrixDelta: maxDelta(gpuMatrices, cpu.cityNed2EcefMatrices),
			maxPairInvariantDelta: maxDelta(gpuInvariants, cpu.cityPairInvariants),
			maxCurveControlDelta: maxDelta(gpuCurves, cpu.cityPairCurveControlsEcef),
			mismatchedSectorIndexes: countMismatches(gpuSectors, cpu.cityPairSectorIndexes),
		};

		gl.deleteBuffer(cityPassBuffer);
		gl.deleteBuffer(curvePassBuffer);
		gl.deleteTexture(cityLonLatTexture);
		gl.deleteTransformFeedback(cityTransformFeedback);
		gl.deleteTransformFeedback(curveTransformFeedback);
		gl.deleteVertexArray(vertexArray);
		gl.deleteProgram(cityProgram);
		gl.deleteProgram(curveProgram);

		return result;
	} catch (error) {
		return { success: false, error: error instanceof Error ? error.message : String(error), phases };
	}
}
