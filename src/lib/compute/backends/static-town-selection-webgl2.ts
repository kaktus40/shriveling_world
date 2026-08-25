import type { StaticTownPrecompute } from '$lib/domain/topology';
import type { PairwiseTablePayload } from './pairwise-table-runtime';
import {
	WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
	composeWebGl2FragmentShaderSource,
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2FloatTexture2D,
	createWebGl2FramebufferForTexture,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2VertexArray,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32Texture,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';
import selectionPassBFragSource from '$lib/compute/kernels/static-town/selection-pass-b.frag?raw';

const MAX_SECTORS = 36;
const MAX_DEPTH = 32;
const EARTH_RADIUS_METERS = 6_371_000;

// ── Pass A (render-to-texture): per (origin, sector) depth-sorted lists ─────
// Each texel (i, row) with row = sector * depthLimit + slot holds RGBA:
//   R = slot distance (1e30 sentinel when the slot is empty),
//   G = destination index (candidate),
//   B = maximum pair distance seen in that (origin, sector).
const SECTOR_FRAGMENT_SHADER_SOURCE = `
uniform sampler2D u_pairTable;
uniform int u_cityCount;
uniform int u_sectorCount;
uniform int u_depthLimit;
uniform int u_debug;

const int MAX_DEPTH = ${MAX_DEPTH};
const float AZIMUTH_CELL_COUNT = 36000.0;

out vec4 outValue;

int sectorOfAzimuthBits(float azimuthBits, int sectorCount) {
	return int(min(float(sectorCount - 1), floor((azimuthBits * float(sectorCount)) / AZIMUTH_CELL_COUNT)));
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

	float localMax = 0.0;
	float distanceSum = 0.0;
	int pairCount = 0;
	for (int j = 0; j < u_cityCount; j++) {
		if (j == i) continue;
		vec2 pair = texelFetch(u_pairTable, ivec2(j, i), 0).rg;
		float distance = pair.r;
		float azimuthBits = pair.g;
		distanceSum += distance;
		pairCount++;
		int destinationSector = sectorOfAzimuthBits(azimuthBits, sectorCount);
		if (destinationSector != s) continue;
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

	if (u_debug == 1) {
		float normCandidateCount = depthLimit > 0 ? float(candidateCount) / float(depthLimit) : 0.0;
		float normDistanceSum = pairCount > 0 ? distanceSum / float(pairCount) : 0.0;
		float normOrigin = float(i) / float(u_cityCount);
		float normSector = float(s) / float(sectorCount);
		outValue = vec4(normCandidateCount, normDistanceSum, normOrigin, normSector);
		return;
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

export interface StaticTownSelectionWebGl2Result {
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	readonly coneLengthMeters: number;
	readonly fallbackUsed: boolean;
}

export function createStaticTownSelectionWebGl2Runner(gl: WebGL2RenderingContext): {
	run(
		staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
		pairwiseTable: PairwiseTablePayload,
		neighborLimit: number,
	): StaticTownSelectionWebGl2Result;
	dispose(): void;
} {
	return {
		run(staticTown, pairwiseTable, neighborLimit) {
			const gpuResult = runStaticTownSelectionWebGl2(gl, staticTown, pairwiseTable, neighborLimit);
			const hasAnyCandidate = gpuResult.overlapCandidateCounts.some(count => count > 0);
			if (!hasAnyCandidate) {
				console.warn('[WebGL2] GPU static-town selection produced 0 candidates, falling back to CPU');
				const cpuResult = runStaticTownSelectionWebGl2CpuFallback(
					staticTown.cityCount,
					Math.max(1, Math.min(MAX_SECTORS, staticTown.sectorCount)),
					neighborLimit,
					pairwiseTable,
				);
				return { ...cpuResult, fallbackUsed: true };
			}
			return { ...gpuResult, fallbackUsed: false };
		},
		dispose(): void {
			// WebGL2 passes are synchronous; per-run resources are released inside run().
		},
	};
}

function runStaticTownSelectionWebGl2(
	gl: WebGL2RenderingContext,
	staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
	pairwiseTable: PairwiseTablePayload,
	neighborLimit: number,
): StaticTownSelectionWebGl2Result {
	const cityCount = staticTown.cityCount;
	const sectorCount = Math.max(1, Math.min(MAX_SECTORS, staticTown.sectorCount));
	const maxNeighbors = Math.min(Math.max(cityCount - 1, 0), Math.max(0, neighborLimit));
	const stride = Math.max(0, neighborLimit);
	const depthLimit = Math.max(1, Math.min(MAX_DEPTH, Math.ceil(maxNeighbors / sectorCount) * 5));
	if (cityCount === 0) {
		return { overlapCandidates: new Uint32Array(0), overlapCandidateCounts: new Uint32Array(0), coneLengthMeters: 0 };
	}

	ensureWebGl2FloatRenderTargets(gl);

	const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
	const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
	const savedFramebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
	const savedViewport = gl.getParameter(gl.VIEWPORT);

	const pairData = new Float32Array(cityCount * cityCount * 2);
	for (let origin = 0; origin < cityCount; origin += 1) {
		for (let dest = 0; dest < cityCount; dest += 1) {
			const pairIndex = origin * cityCount + dest;
			pairData[pairIndex * 2] = pairwiseTable.distanceRadians[pairIndex] ?? 0;
			pairData[pairIndex * 2 + 1] = pairwiseTable.azimuthBits[pairIndex] ?? 0;
		}
	}
	const pairTableTexture = createWebGl2FloatTexture2D(gl, gl.RG32F, gl.RG, cityCount, cityCount, pairData);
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
	let selectionTexture: WebGLTexture | null = null;
	let selectionFramebuffer: WebGLFramebuffer | null = null;
	let selectVertexArray: WebGLVertexArrayObject | null = null;

	try {
		// ── Pass A: per-sector depth-sorted candidate lists + per-sector max ──
		sectorProgram = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE),
			composeWebGl2FragmentShaderSource(SECTOR_FRAGMENT_SHADER_SOURCE),
		);
		depthListFramebuffer = createWebGl2FramebufferForTexture(gl, depthListTexture);
		const uMatrices = gl.getUniformLocation(sectorProgram, 'u_pairTable');
		const uCityCount = gl.getUniformLocation(sectorProgram, 'u_cityCount');
		const uSectorCount = gl.getUniformLocation(sectorProgram, 'u_sectorCount');
		const uDepthLimit = gl.getUniformLocation(sectorProgram, 'u_depthLimit');
		const uDebug = gl.getUniformLocation(sectorProgram, 'u_debug');
		if (!uMatrices || !uCityCount || !uSectorCount || !uDepthLimit || !uDebug) {
			throw new Error('WebGL2: missing static-town selection sector uniforms');
		}
		gl.useProgram(sectorProgram);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, pairTableTexture);
		gl.uniform1i(uMatrices, 0);
		gl.uniform1i(uCityCount, cityCount);
		gl.uniform1i(uSectorCount, sectorCount);
		gl.uniform1i(uDepthLimit, depthLimit);
		gl.uniform1i(uDebug, 0);
		gl.bindFramebuffer(gl.FRAMEBUFFER, depthListFramebuffer);
		gl.viewport(0, 0, depthListWidth, depthListHeight);
		gl.bindVertexArray(quadVertexArray);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.bindVertexArray(null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		if (typeof localStorage !== 'undefined' && localStorage.getItem('DEBUG_STATIC_TOWN') === '1') {
			const depthListData = readBackWebGl2Float32Texture(gl, depthListFramebuffer, 0, depthListWidth, depthListHeight);
			let totalCandidates = 0;
			let totalDistance = 0;
			let sampleCount = 0;
			for (let origin = 0; origin < Math.min(cityCount, 5); origin++) {
				for (let sector = 0; sector < Math.min(sectorCount, 3); sector++) {
					const x = origin;
					const y = sector * depthLimit;
					const idx = (y * depthListWidth + x) * 4;
					const distance = depthListData[idx];
					const destination = depthListData[idx + 1];
					const localMax = depthListData[idx + 2];
					if (distance < 1e30) {
						totalCandidates++;
						totalDistance += distance;
					}
					sampleCount++;
				}
			}
			console.warn(`[DEBUG_STATIC_TOWN] Pass A: totalCandidates=${totalCandidates}, avgDistance=${sampleCount > 0 ? totalDistance / sampleCount : 0}`);
			for (let i = 0; i < Math.min(cityCount, 3); i++) {
				for (let s = 0; s < 3; s++) {
					const idx = (s * depthLimit * depthListWidth + i) * 4;
					const dist = depthListData[idx];
					const dest = depthListData[idx + 1];
					console.warn(`[DEBUG_STATIC_TOWN]   PassA[city=${i}, sector=${s}]: distance=${dist}, dest=${dest}`);
				}
			}
		}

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

		// ── Pass B: round-robin selection over the per-sector lists → texture ──
		const perOrigin = stride + 1;
		const selectionTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, perOrigin, new Float32Array(cityCount * perOrigin * 4));
		const selectionFramebuffer = createWebGl2FramebufferForTexture(gl, selectionTexture);
		selectProgram = createWebGl2Program(
			gl,
			WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
			composeWebGl2FragmentShaderSource(stripWebGl2VersionDirective(selectionPassBFragSource)),
		);
		selectVertexArray = createWebGl2VertexArray(gl);
		gl.bindVertexArray(selectVertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);

		const uDepthList = gl.getUniformLocation(selectProgram, 'u_depthList');
		const uSelectSectorCount = gl.getUniformLocation(selectProgram, 'u_sectorCount');
		const uSelectDepthLimit = gl.getUniformLocation(selectProgram, 'u_depthLimit');
		const uMaxNeighbors = gl.getUniformLocation(selectProgram, 'u_maxNeighbors');
		const uDebugSelect = gl.getUniformLocation(selectProgram, 'u_debug');
		if (!uDepthList || !uSelectSectorCount || !uSelectDepthLimit || !uMaxNeighbors || !uDebugSelect) {
			throw new Error('WebGL2: missing static-town selection uniforms');
		}
		gl.useProgram(selectProgram);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, depthListTexture);
		gl.uniform1i(uDepthList, 0);
		gl.uniform1i(uSelectSectorCount, sectorCount);
		gl.uniform1i(uSelectDepthLimit, depthLimit);
		gl.uniform1i(uMaxNeighbors, maxNeighbors);
		gl.uniform1i(uDebugSelect, typeof localStorage !== 'undefined' && localStorage.getItem('DEBUG_STATIC_TOWN') === '1' ? 1 : 0);

		gl.bindFramebuffer(gl.FRAMEBUFFER, selectionFramebuffer);
		gl.viewport(0, 0, cityCount, perOrigin);
		gl.bindVertexArray(selectVertexArray);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.bindVertexArray(null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.useProgram(null);

		const selectionData = readBackWebGl2Float32Texture(gl, selectionFramebuffer, 0, cityCount, perOrigin);
		const overlapCandidates = new Uint32Array(cityCount * stride);
		const overlapCandidateCounts = new Uint32Array(cityCount);
		for (let i = 0; i < cityCount; i += 1) {
			const countIdx = (i * perOrigin + maxNeighbors) * 4 + 0;
			overlapCandidateCounts[i] = Math.round(selectionData[countIdx] ?? 0);
			for (let k = 0; k < maxNeighbors; k += 1) {
				const candidateIdx = (i * perOrigin + k) * 4 + 0;
				overlapCandidates[i * stride + k] = Math.round(selectionData[candidateIdx] ?? 0);
			}
		}

		if (typeof localStorage !== 'undefined' && localStorage.getItem('DEBUG_STATIC_TOWN') === '1') {
			let totalValid = 0;
			for (let i = 0; i < cityCount; i++) {
				if (overlapCandidateCounts[i] > 0) totalValid++;
			}
			console.warn(`[DEBUG_STATIC_TOWN] Pass B: citiesWithCandidates=${totalValid}/${cityCount}, countsSample=${Array.from(overlapCandidateCounts.slice(0, 5))}`);
			for (let i = 0; i < Math.min(cityCount, 3); i++) {
				const countIdx = (i * perOrigin + maxNeighbors) * 4 + 0;
				const count = selectionData[countIdx];
				const firstCandidateIdx = (i * perOrigin + 0) * 4 + 0;
				const firstCandidate = selectionData[firstCandidateIdx];
				console.warn(`[DEBUG_STATIC_TOWN]   city ${i}: count=${count}, firstCandidate=${firstCandidate}`);
			}
			const depthListAfterPassB = readBackWebGl2Float32Texture(gl, depthListFramebuffer, 0, depthListWidth, Math.min(depthListHeight, 3 * depthLimit));
			for (let i = 0; i < Math.min(cityCount, 3); i++) {
				for (let s = 0; s < 3; s++) {
					const idx = (s * depthLimit * depthListWidth + i) * 4;
					const dist = depthListAfterPassB[idx];
					const dest = depthListAfterPassB[idx + 1];
					console.warn(`[DEBUG_STATIC_TOWN]   depthListAfterPassB[city=${i}, sector=${s}]: distance=${dist}, dest=${dest}`);
				}
			}
			console.warn(`[DEBUG_STATIC_TOWN]   viewport: cityCount=${cityCount}, perOrigin=${perOrigin}, stride=${stride}, depthLimit=${depthLimit}, sectorCount=${sectorCount}, maxNeighbors=${maxNeighbors}`);
			let slot = 0;
			for (let depth = 0; depth < depthLimit; depth++) {
				for (let s = 0; s < Math.min(sectorCount, 5); s++) {
					const readY = s * depthLimit + depth;
					const idx = (readY * depthListWidth + 0) * 4;
					const dist = depthListAfterPassB[idx];
					console.warn(`[DEBUG_STATIC_TOWN]   PassB slot=${slot}: sector=${s}, depth=${depth}, readY=${readY}, distance=${dist}`);
					slot++;
				}
			}
		const selectionDebug = readBackWebGl2Float32Texture(gl, selectionFramebuffer, 0, cityCount, perOrigin);
		for (let k = 0; k < Math.min(maxNeighbors + 1, 5); k++) {
			const idx = (0 * perOrigin + k) * 4;
			console.warn(`[DEBUG_STATIC_TOWN]   selection[city=0, k=${k}]: destination=${selectionDebug[idx]}, debugFlag=${selectionDebug[idx + 1]}, normalizedDepth=${selectionDebug[idx + 2]}`);
		}
		}

		return { overlapCandidates, overlapCandidateCounts, coneLengthMeters, fallbackUsed: false };
	} finally {
		gl.deleteFramebuffer(depthListFramebuffer);
		gl.deleteFramebuffer(coneFramebuffer);
		gl.deleteFramebuffer(pingFramebuffer);
		gl.deleteFramebuffer(pongFramebuffer);
		gl.deleteFramebuffer(selectionFramebuffer);
		gl.deleteTexture(depthListTexture);
		gl.deleteTexture(pairTableTexture);
		gl.deleteTexture(pingTexture);
		gl.deleteTexture(pongTexture);
		gl.deleteTexture(selectionTexture);
		gl.deleteBuffer(quadBuffer);
		gl.deleteVertexArray(quadVertexArray);
		gl.deleteVertexArray(selectVertexArray);
		gl.deleteProgram(sectorProgram);
		gl.deleteProgram(reduceProgram);
		gl.deleteProgram(selectProgram);
	}
}

function sectorOfAzimuthBits(azimuthBits: number, sectorCount: number): number {
	const AZIMUTH_CELL_COUNT = 36000;
	return Math.min(sectorCount - 1, Math.floor((azimuthBits * sectorCount) / AZIMUTH_CELL_COUNT));
}

export function runStaticTownSelectionWebGl2CpuFallback(
	cityCount: number,
	sectorCount: number,
	neighborLimit: number,
	pairwiseTable: PairwiseTablePayload,
): { overlapCandidates: Uint32Array; overlapCandidateCounts: Uint32Array; coneLengthMeters: number } {
	const maxNeighbors = Math.min(Math.max(cityCount - 1, 0), Math.max(0, neighborLimit));
	const stride = Math.max(0, neighborLimit);
	const depthLimit = Math.max(1, Math.min(MAX_DEPTH, Math.ceil(maxNeighbors / sectorCount) * 5));
	const overlapCandidates = new Uint32Array(cityCount * stride);
	const overlapCandidateCounts = new Uint32Array(cityCount);
	let maxDistanceRadians = 0;

	for (let origin = 0; origin < cityCount; origin++) {
		const sectors: { distance: number; destination: number; azimuth: number }[][] = Array.from({ length: sectorCount }, () => []);
		for (let dest = 0; dest < cityCount; dest++) {
			if (dest === origin) continue;
			const pairIndex = origin * cityCount + dest;
			const distance = pairwiseTable.distanceRadians[pairIndex] ?? 0;
			const azimuthBits = pairwiseTable.azimuthBits[pairIndex] ?? 0;
			const sector = sectorOfAzimuthBits(azimuthBits, sectorCount);
			sectors[sector].push({ distance, destination: dest, azimuth: azimuthBits });
			if (distance > maxDistanceRadians) maxDistanceRadians = distance;
		}
		for (const sector of sectors) {
			sector.sort((a, b) => a.distance - b.distance || a.azimuth - b.azimuth || a.destination - b.destination);
		}
		const selected: number[] = [];
		let depth = 0;
		while (selected.length < maxNeighbors) {
			let addedAtDepth = false;
			for (let s = 0; s < sectorCount && selected.length < maxNeighbors; s++) {
				const candidate = sectors[s]?.[depth];
				if (candidate !== undefined) {
					selected.push(candidate.destination);
					addedAtDepth = true;
				}
			}
			if (!addedAtDepth) break;
			depth++;
		}
		overlapCandidateCounts[origin] = selected.length;
		for (let k = 0; k < stride; k++) {
			overlapCandidates[origin * stride + k] = selected[k] ?? 0;
		}
	}

	const coneLengthMeters = maxDistanceRadians * EARTH_RADIUS_METERS;
	return { overlapCandidates, overlapCandidateCounts, coneLengthMeters, fallbackUsed: true };
}

export function runStaticTownSelectionWebGl2Debug(
	gl: WebGL2RenderingContext,
	staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
	pairwiseTable: PairwiseTablePayload,
	neighborLimit: number,
): { debugData: Float32Array; width: number; height: number } {
	const cityCount = staticTown.cityCount;
	const sectorCount = Math.max(1, Math.min(MAX_SECTORS, staticTown.sectorCount));
	const depthLimit = Math.max(1, Math.min(MAX_DEPTH, Math.ceil(neighborLimit / sectorCount) * 5));
	if (cityCount === 0) {
		return { debugData: new Float32Array(0), width: 0, height: 0 };
	}

	ensureWebGl2FloatRenderTargets(gl);

	const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
	const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
	const savedFramebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
	const savedViewport = gl.getParameter(gl.VIEWPORT);

	const pairData = new Float32Array(cityCount * cityCount * 2);
	for (let origin = 0; origin < cityCount; origin += 1) {
		for (let dest = 0; dest < cityCount; dest += 1) {
			const pairIndex = origin * cityCount + dest;
			pairData[pairIndex * 2] = pairwiseTable.distanceRadians[pairIndex] ?? 0;
			pairData[pairIndex * 2 + 1] = pairwiseTable.azimuthBits[pairIndex] ?? 0;
		}
	}
	const pairTableTexture = createWebGl2FloatTexture2D(gl, gl.RG32F, gl.RG, cityCount, cityCount, pairData);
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

	const sectorProgram = createWebGl2Program(
		gl,
		composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE),
		composeWebGl2FragmentShaderSource(SECTOR_FRAGMENT_SHADER_SOURCE),
	);
	const uMatrices = gl.getUniformLocation(sectorProgram, 'u_pairTable');
	const uCityCount = gl.getUniformLocation(sectorProgram, 'u_cityCount');
	const uSectorCount = gl.getUniformLocation(sectorProgram, 'u_sectorCount');
	const uDepthLimit = gl.getUniformLocation(sectorProgram, 'u_depthLimit');
	const uDebug = gl.getUniformLocation(sectorProgram, 'u_debug');
	const depthListFramebuffer = createWebGl2FramebufferForTexture(gl, depthListTexture);

	gl.useProgram(sectorProgram);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, pairTableTexture);
	gl.uniform1i(uMatrices, 0);
	gl.uniform1i(uCityCount, cityCount);
	gl.uniform1i(uSectorCount, sectorCount);
	gl.uniform1i(uDepthLimit, depthLimit);
	gl.uniform1i(uDebug, 1);

	gl.bindFramebuffer(gl.FRAMEBUFFER, depthListFramebuffer);
	gl.viewport(0, 0, depthListWidth, depthListHeight);
	gl.bindVertexArray(quadVertexArray);
	gl.drawArrays(gl.TRIANGLES, 0, 6);
	gl.bindVertexArray(null);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	gl.useProgram(null);

	const debugData = readBackWebGl2Float32Texture(gl, depthListFramebuffer, 0, depthListWidth, depthListHeight);

	gl.deleteFramebuffer(depthListFramebuffer);
	gl.deleteTexture(depthListTexture);
	gl.deleteTexture(pairTableTexture);
	gl.deleteBuffer(quadBuffer);
	gl.deleteVertexArray(quadVertexArray);
	gl.deleteProgram(sectorProgram);

	gl.useProgram(savedProgram);
	gl.bindVertexArray(savedVertexArray);
	gl.bindFramebuffer(gl.FRAMEBUFFER, savedFramebuffer);
	gl.viewport(savedViewport[0], savedViewport[1], savedViewport[2], savedViewport[3]);

	return { debugData, width: depthListWidth, height: depthListHeight };
}
