import type { StaticTownPrecompute } from '$lib/domain/precompute';
import {
	WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
	composeWebGl2FragmentShaderSource,
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2Buffer,
	createWebGl2FloatTexture2D,
	createWebGl2FramebufferForTexture,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2VertexArray,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32Texture,
	readBackWebGl2Uint32Buffer,
	runWebGl2TransformFeedbackPass,
} from '$lib/compute/webgl2/pass-utils';

const MAX_SECTORS = 36;
const MAX_DEPTH = 34;
const EARTH_RADIUS_METERS = 6_371_000;

const TF_MINIMAL_FRAGMENT = `#version 300 es
precision highp float;
void main() { discard; }
`;

// ── Pass A (render-to-texture): per (origin, sector) depth-sorted lists ─────
// Each texel (i, row) with row = sector * depthLimit + slot holds RGBA:
//   R = slot distance (1e30 sentinel when the slot is empty),
//   G = destination index (candidate),
//   B = maximum pair distance seen in that (origin, sector).
const SECTOR_FRAGMENT_SHADER_SOURCE = `
uniform sampler2D u_matrices;
uniform int u_cityCount;
uniform int u_sectorCount;
uniform int u_depthLimit;

const float TWO_PI = 6.283185307179586;
const int MAX_DEPTH = 34;

out vec4 outValue;

vec2 readLatitudeLongitude(int cityIndex) {
	vec3 position = texelFetch(u_matrices, ivec2(cityIndex, 3), 0).xyz;
	float len = max(length(position), 0.000001);
	vec3 unit = position / len;
	return vec2(asin(clamp(unit.y, -1.0, 1.0)), atan(unit.z, unit.x));
}

bool lessCandidate(float leftDistance, uint leftDestination, float rightDistance, uint rightDestination) {
	return leftDistance < rightDistance || (leftDistance == rightDistance && leftDestination < rightDestination);
}

void main() {
	int i = int(gl_FragCoord.x);
	int row = int(gl_FragCoord.y);
	int sectorCount = u_sectorCount;
	int depthLimit = u_depthLimit;
	int s = row / depthLimit;
	int d = row % depthLimit;
	if (i >= u_cityCount || s >= sectorCount) {
		outValue = vec4(1e30, -1.0, 0.0, 0.0);
		return;
	}

	float bestDistances[MAX_DEPTH];
	uint bestDestinations[MAX_DEPTH];
	int candidateCount = 0;
	for (int depth = 0; depth < MAX_DEPTH; depth++) {
		bestDistances[depth] = 1e30;
		bestDestinations[depth] = 4294967295u;
	}

	vec2 originLatLon = readLatitudeLongitude(i);
	float localMax = 0.0;
	for (int j = 0; j < u_cityCount; j++) {
		if (j == i) continue;
		vec2 destinationLatLon = readLatitudeLongitude(j);
		float deltaLongitude = destinationLatLon.y - originLatLon.y;
		float sinOriginLatitude = sin(originLatLon.x);
		float sinDestinationLatitude = sin(destinationLatLon.x);
		float cosOriginLatitude = cos(originLatLon.x);
		float cosDestinationLatitude = cos(destinationLatLon.x);
		float centralAngle = sinOriginLatitude * sinDestinationLatitude + cosOriginLatitude * cosDestinationLatitude * cos(deltaLongitude);
		float y = sin(deltaLongitude) * cos(destinationLatLon.x);
		float x = cos(originLatLon.x) * sin(destinationLatLon.x) - sin(originLatLon.x) * cos(destinationLatLon.x) * cos(deltaLongitude);
		float rawAzimuth = atan(y, x);
		float forwardAzimuth = rawAzimuth >= 0.0 ? rawAzimuth : rawAzimuth + TWO_PI;
		int destinationSector = int(floor((forwardAzimuth * float(sectorCount)) / TWO_PI));
		if (destinationSector >= sectorCount) destinationSector = sectorCount - 1;
		if (destinationSector != s) continue;
		float distance = acos(clamp(centralAngle, -1.0, 1.0));
		if (distance > localMax) localMax = distance;
		if (candidateCount < depthLimit) {
			bestDistances[candidateCount] = distance;
			bestDestinations[candidateCount] = uint(j);
			candidateCount++;
			int insertIndex = candidateCount - 1;
			for (int step = 0; step < depthLimit; step++) {
				if (insertIndex == 0) break;
				int previous = insertIndex - 1;
				if (lessCandidate(bestDistances[insertIndex], bestDestinations[insertIndex], bestDistances[previous], bestDestinations[previous])) {
					float tmpDistance = bestDistances[previous];
					uint tmpDestination = bestDestinations[previous];
					bestDistances[previous] = bestDistances[insertIndex];
					bestDestinations[previous] = bestDestinations[insertIndex];
					bestDistances[insertIndex] = tmpDistance;
					bestDestinations[insertIndex] = tmpDestination;
					insertIndex = previous;
				} else {
					break;
				}
			}
		} else {
			int last = depthLimit - 1;
			if (lessCandidate(distance, uint(j), bestDistances[last], bestDestinations[last])) {
				bestDistances[last] = distance;
				bestDestinations[last] = uint(j);
				int insertIndex = last;
				for (int step = 0; step < depthLimit; step++) {
					if (insertIndex == 0) break;
					int previous = insertIndex - 1;
					if (lessCandidate(bestDistances[insertIndex], bestDestinations[insertIndex], bestDistances[previous], bestDestinations[previous])) {
						float tmpDistance = bestDistances[previous];
						uint tmpDestination = bestDestinations[previous];
						bestDistances[previous] = bestDistances[insertIndex];
						bestDestinations[previous] = bestDestinations[insertIndex];
						bestDistances[insertIndex] = tmpDistance;
						bestDestinations[insertIndex] = tmpDestination;
						insertIndex = previous;
					} else {
						break;
					}
				}
			}
		}
	}

	float outDistance = d < candidateCount ? bestDistances[d] : 1e30;
	float outDestination = d < candidateCount ? float(bestDestinations[d]) : -1.0;
	outValue = vec4(outDistance, outDestination, localMax, 0.0);
}
`;

// ── Max bisection reduction (render-to-texture) ────────────────────────────
// Halves along X until width == 1, then along Y until 1x1. The final pass
// derives the dataset-fixed cone length on the GPU and emits it in .r.
const REDUCE_FRAGMENT_SHADER_SOURCE = `
uniform sampler2D u_prev;
uniform int u_prevWidth;
uniform int u_prevHeight;
uniform int u_axis;
uniform int u_srcChannel;
uniform int u_derive;

out vec4 outValue;

float sampleValue(ivec2 coord) {
	vec4 texel = texelFetch(u_prev, coord, 0);
	return u_srcChannel == 0 ? texel.b : texel.r;
}

void main() {
	int x = int(gl_FragCoord.x);
	int y = int(gl_FragCoord.y);
	float value;
	if (u_axis == 0) {
		value = sampleValue(ivec2(x * 2, y));
		if (x * 2 + 1 < u_prevWidth) {
			value = max(value, sampleValue(ivec2(x * 2 + 1, y)));
		}
	} else {
		value = sampleValue(ivec2(x, y * 2));
		if (y * 2 + 1 < u_prevHeight) {
			value = max(value, sampleValue(ivec2(x, y * 2 + 1)));
		}
	}
	if (u_derive == 1) {
		value = 6371000.0 * min(0.99, 2.0 * value);
	}
	outValue = vec4(value, 0.0, 0.0, 0.0);
}
`;

// ── Pass B (transform feedback): round-robin selection ─────────────────────
// Vertex (i, k) for k < stride emits the k-th selected candidate of origin i,
// reading the per-sector sorted lists from the pass-A texture. The extra vertex
// k == stride emits the per-origin overlap candidate count.
const SELECT_VERTEX_SHADER_SOURCE = `
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_depthList;
uniform int u_sectorCount;
uniform int u_depthLimit;
uniform int u_maxNeighbors;
uniform int u_stride;

flat out uint o_value;

void main() {
	int perOrigin = u_stride + 1;
	int i = gl_VertexID / perOrigin;
	int k = gl_VertexID % perOrigin;

	if (k == u_stride) {
		uint emitted = 0u;
		for (int slot = 0; slot < u_maxNeighbors; slot++) {
			int sector = slot % u_sectorCount;
			int depth = slot / u_sectorCount;
			if (depth < u_depthLimit) {
				vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
				if (texel.r < 1e30) {
					emitted++;
				}
			}
		}
		o_value = emitted;
		return;
	}

	if (k < u_maxNeighbors) {
		int sector = k % u_sectorCount;
		int depth = k / u_sectorCount;
		if (depth < u_depthLimit) {
			vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
			if (texel.r < 1e30) {
				o_value = uint(texel.g);
				return;
			}
		}
	}
	o_value = 0u;
}
`;

export interface StaticTownSelectionWebGl2Result {
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	readonly coneLengthMeters: number;
}

export function createStaticTownSelectionWebGl2Runner(gl: WebGL2RenderingContext): {
	run(
		staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount' | 'cityNed2EcefMatrices'>,
		neighborLimit: number,
	): StaticTownSelectionWebGl2Result;
	dispose(): void;
} {
	return {
		run(staticTown, neighborLimit) {
			return runStaticTownSelectionWebGl2(gl, staticTown, neighborLimit);
		},
		dispose(): void {
			// WebGL2 passes are synchronous; per-run resources are released inside run().
		},
	};
}

function runStaticTownSelectionWebGl2(
	gl: WebGL2RenderingContext,
	staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount' | 'cityNed2EcefMatrices'>,
	neighborLimit: number,
): StaticTownSelectionWebGl2Result {
	const cityCount = staticTown.cityCount;
	const sectorCount = Math.max(1, Math.min(MAX_SECTORS, staticTown.sectorCount));
	const maxNeighbors = Math.min(Math.max(cityCount - 1, 0), Math.max(0, neighborLimit));
	const stride = Math.max(0, neighborLimit);
	const depthLimit = Math.max(1, Math.min(MAX_DEPTH, Math.ceil(maxNeighbors / sectorCount)));
	if (cityCount === 0) {
		return { overlapCandidates: new Uint32Array(0), overlapCandidateCounts: new Uint32Array(0), coneLengthMeters: 0 };
	}

	ensureWebGl2FloatRenderTargets(gl);

	const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
	const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
	const savedFramebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
	const savedViewport = gl.getParameter(gl.VIEWPORT);

	const matricesTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, 4, staticTown.cityNed2EcefMatrices);
	const depthListWidth = cityCount;
	const depthListHeight = sectorCount * depthLimit;
	const depthListTexture = createWebGl2Texture2D(gl, gl.RGBA32F, depthListWidth, depthListHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
	const quadBuffer = createWebGl2FullscreenQuadBuffer(gl);
	const quadVertexArray = createWebGl2VertexArray(gl);
	gl.bindVertexArray(quadVertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	gl.bindVertexArray(null);

	let sectorProgram: WebGLProgram | null = null;
	let reduceProgram: WebGLProgram | null = null;
	let selectProgram: WebGLProgram | null = null;
	let depthListFramebuffer: WebGLFramebuffer | null = null;
	let pingFramebuffer: WebGLFramebuffer | null = null;
	let pongFramebuffer: WebGLFramebuffer | null = null;
	let pingTexture: WebGLTexture | null = null;
	let pongTexture: WebGLTexture | null = null;
	let finalTexture: WebGLTexture | null = null;
	let coneFramebuffer: WebGLFramebuffer | null = null;
	let selectionBuffer: WebGLBuffer | null = null;
	let selectVertexArray: WebGLVertexArrayObject | null = null;
	let selectTransformFeedback: WebGLTransformFeedback | null = null;

	try {
		// ── Pass A: per-sector depth-sorted candidate lists + per-sector max ──
		sectorProgram = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE),
			composeWebGl2FragmentShaderSource(SECTOR_FRAGMENT_SHADER_SOURCE),
		);
		depthListFramebuffer = createWebGl2FramebufferForTexture(gl, depthListTexture);
		const uMatrices = gl.getUniformLocation(sectorProgram, 'u_matrices');
		const uCityCount = gl.getUniformLocation(sectorProgram, 'u_cityCount');
		const uSectorCount = gl.getUniformLocation(sectorProgram, 'u_sectorCount');
		const uDepthLimit = gl.getUniformLocation(sectorProgram, 'u_depthLimit');
		if (!uMatrices || !uCityCount || !uSectorCount || !uDepthLimit) {
			throw new Error('WebGL2: missing static-town selection sector uniforms');
		}
		gl.useProgram(sectorProgram);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, matricesTexture);
		gl.uniform1i(uMatrices, 0);
		gl.uniform1i(uCityCount, cityCount);
		gl.uniform1i(uSectorCount, sectorCount);
		gl.uniform1i(uDepthLimit, depthLimit);
		gl.bindFramebuffer(gl.FRAMEBUFFER, depthListFramebuffer);
		gl.viewport(0, 0, depthListWidth, depthListHeight);
		gl.bindVertexArray(quadVertexArray);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.bindVertexArray(null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);

		// ── Max bisection reduction over the pass-A max channel; derive last ──
		reduceProgram = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE),
			composeWebGl2FragmentShaderSource(REDUCE_FRAGMENT_SHADER_SOURCE),
		);
		const uPrev = gl.getUniformLocation(reduceProgram, 'u_prev');
		const uPrevWidth = gl.getUniformLocation(reduceProgram, 'u_prevWidth');
		const uPrevHeight = gl.getUniformLocation(reduceProgram, 'u_prevHeight');
		const uAxis = gl.getUniformLocation(reduceProgram, 'u_axis');
		const uSrcChannel = gl.getUniformLocation(reduceProgram, 'u_srcChannel');
		const uDerive = gl.getUniformLocation(reduceProgram, 'u_derive');
		if (!uPrev || !uPrevWidth || !uPrevHeight || !uAxis || !uSrcChannel || !uDerive) {
			throw new Error('WebGL2: missing static-town selection reduce uniforms');
		}

		pingTexture = createWebGl2Texture2D(gl, gl.RGBA32F, depthListWidth, depthListHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		pongTexture = createWebGl2Texture2D(gl, gl.RGBA32F, depthListWidth, depthListHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		pingFramebuffer = createWebGl2FramebufferForTexture(gl, pingTexture);
		pongFramebuffer = createWebGl2FramebufferForTexture(gl, pongTexture);

		let srcTexture = depthListTexture;
		let srcChannel = 0;
		let w = depthListWidth;
		let h = depthListHeight;
		let step = 0;

		do {
			const axis = w > 1 ? 0 : 1;
			const nextW = axis === 0 ? Math.ceil(w / 2) : w;
			const nextH = axis === 0 ? h : Math.ceil(h / 2);
			const isLast = nextW === 1 && nextH === 1;
			const outFramebuffer = (step % 2 === 0) ? pongFramebuffer : pingFramebuffer;
			const outTexture = (step % 2 === 0) ? pongTexture : pingTexture;

			gl.useProgram(reduceProgram);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, srcTexture);
			gl.uniform1i(uPrev, 0);
			gl.uniform1i(uPrevWidth, w);
			gl.uniform1i(uPrevHeight, h);
			gl.uniform1i(uAxis, axis);
			gl.uniform1i(uSrcChannel, srcChannel);
			gl.uniform1i(uDerive, isLast ? 1 : 0);
			gl.bindFramebuffer(gl.FRAMEBUFFER, outFramebuffer);
			gl.viewport(0, 0, nextW, nextH);
			gl.bindVertexArray(quadVertexArray);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
			gl.bindVertexArray(null);
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);

			srcTexture = outTexture;
			srcChannel = 1;
			w = nextW;
			h = nextH;
			finalTexture = outTexture;
			step++;
		} while (w > 1 || h > 1);
		coneFramebuffer = createWebGl2FramebufferForTexture(gl, finalTexture!);
		const coneLengthData = readBackWebGl2Float32Texture(gl, coneFramebuffer, 0, 1, 1);
		const coneLengthMeters = coneLengthData[0] ?? 0;

		// ── Pass B: round-robin selection over the per-sector lists → TF ──
		const perOrigin = stride + 1;
		const totalVertices = cityCount * perOrigin;
		selectionBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_COPY, new Uint32Array(totalVertices));
		selectProgram = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(SELECT_VERTEX_SHADER_SOURCE),
			TF_MINIMAL_FRAGMENT,
			['o_value'],
			gl.SEPARATE_ATTRIBS,
		);
		selectVertexArray = createWebGl2VertexArray(gl);
		selectTransformFeedback = gl.createTransformFeedback();
		if (!selectTransformFeedback) {
			throw new Error('WebGL2: failed to create static-town selection transform feedback');
		}
		const uDepthList = gl.getUniformLocation(selectProgram, 'u_depthList');
		const uSelectSectorCount = gl.getUniformLocation(selectProgram, 'u_sectorCount');
		const uSelectDepthLimit = gl.getUniformLocation(selectProgram, 'u_depthLimit');
		const uMaxNeighbors = gl.getUniformLocation(selectProgram, 'u_maxNeighbors');
		const uStride = gl.getUniformLocation(selectProgram, 'u_stride');
		if (!uDepthList || !uSelectSectorCount || !uSelectDepthLimit || !uMaxNeighbors || !uStride) {
			throw new Error('WebGL2: missing static-town selection uniforms');
		}
		gl.useProgram(selectProgram);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, depthListTexture);
		gl.uniform1i(uDepthList, 0);
		gl.uniform1i(uSelectSectorCount, sectorCount);
		gl.uniform1i(uSelectDepthLimit, depthLimit);
		gl.uniform1i(uMaxNeighbors, maxNeighbors);
		gl.uniform1i(uStride, stride);
		runWebGl2TransformFeedbackPass(gl, selectTransformFeedback, selectVertexArray, selectionBuffer, () => gl.drawArrays(gl.POINTS, 0, totalVertices));

		const rawSelection = readBackWebGl2Uint32Buffer(gl, gl.ARRAY_BUFFER, selectionBuffer, totalVertices);
		const overlapCandidates = new Uint32Array(cityCount * stride);
		const overlapCandidateCounts = new Uint32Array(cityCount);
		for (let i = 0; i < cityCount; i += 1) {
			overlapCandidateCounts[i] = rawSelection[i * perOrigin + stride] ?? 0;
			for (let k = 0; k < stride; k += 1) {
				overlapCandidates[i * stride + k] = rawSelection[i * perOrigin + k] ?? 0;
			}
		}

		return { overlapCandidates, overlapCandidateCounts, coneLengthMeters };
	} finally {
		gl.deleteFramebuffer(depthListFramebuffer);
		gl.deleteFramebuffer(coneFramebuffer);
		gl.deleteFramebuffer(pingFramebuffer);
		gl.deleteFramebuffer(pongFramebuffer);
		gl.deleteTexture(depthListTexture);
		gl.deleteTexture(matricesTexture);
		gl.deleteTexture(pingTexture);
		gl.deleteTexture(pongTexture);
		gl.deleteBuffer(quadBuffer);
		gl.deleteBuffer(selectionBuffer);
		gl.deleteVertexArray(quadVertexArray);
		gl.deleteVertexArray(selectVertexArray);
		gl.deleteTransformFeedback(selectTransformFeedback);
		gl.deleteProgram(sectorProgram);
		gl.deleteProgram(reduceProgram);
		gl.deleteProgram(selectProgram);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, savedFramebuffer as WebGLFramebuffer | null);
		if (savedViewport) gl.viewport(savedViewport[0], savedViewport[1], savedViewport[2], savedViewport[3]);
	}
}
