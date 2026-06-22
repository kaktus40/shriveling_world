import type {
	WebGl2BoundaryAlgebreDispatchResources,
	WebGl2CiseledConesDispatchResources,
} from './buffers';

/** Texture sampler binding used by the WebGL2 pass helpers. */
export interface GlTextureSamplerBinding {
	readonly unit: number;
	readonly texture: WebGLTexture;
	readonly uniformLocation: WebGLUniformLocation;
}

/** Binds a list of WebGL2 textures to explicit sampler uniforms. */
export function bindGlTextureSamplers(
	gl: WebGL2RenderingContext,
	bindings: readonly GlTextureSamplerBinding[],
): void {
	for (const binding of bindings) {
		gl.activeTexture(gl.TEXTURE0 + binding.unit);
		gl.bindTexture(gl.TEXTURE_2D, binding.texture);
		gl.uniform1i(binding.uniformLocation, binding.unit);
	}
}

/** Public export documented for Typedoc. */
export function bindBoundaryTextures(
	gl: WebGL2RenderingContext,
	resources: WebGl2BoundaryAlgebreDispatchResources,
): void {
	const cityMatricesLocation = gl.getUniformLocation(resources.program, 'u_cityMatrices');
	const cityContourIndexesLocation = gl.getUniformLocation(resources.program, 'u_cityContourIndexes');
	const contourNVectorsLocation = gl.getUniformLocation(resources.program, 'u_contourNVectors');
	const contourOffsetsLocation = gl.getUniformLocation(resources.program, 'u_contourOffsets');
	const contourSizesLocation = gl.getUniformLocation(resources.program, 'u_contourSizes');
	const azimuthIntervalsLocation = gl.getUniformLocation(resources.program, 'u_azimuthIntervals');
	if (
		!cityMatricesLocation ||
		!cityContourIndexesLocation ||
		!contourNVectorsLocation ||
		!contourOffsetsLocation ||
		!contourSizesLocation ||
		!azimuthIntervalsLocation
	) {
		throw new Error('WebGL2 boundary raycast uniform lookup failed');
	}
	bindGlTextureSamplers(gl, [
		{ unit: 0, texture: resources.cityMatricesTexture, uniformLocation: cityMatricesLocation },
		{ unit: 1, texture: resources.cityContourIndexesTexture, uniformLocation: cityContourIndexesLocation },
		{ unit: 2, texture: resources.contourNVectorsTexture, uniformLocation: contourNVectorsLocation },
		{ unit: 3, texture: resources.contourOffsetsTexture, uniformLocation: contourOffsetsLocation },
		{ unit: 4, texture: resources.contourSizesTexture, uniformLocation: contourSizesLocation },
		{ unit: 5, texture: resources.azimuthIntervalsTexture, uniformLocation: azimuthIntervalsLocation },
	]);
}

/** Public export documented for Typedoc. */
export function bindCiseledConesTextures(
	gl: WebGL2RenderingContext,
	resources: WebGl2CiseledConesDispatchResources,
): void {
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, resources.cityMatricesTexture);
	const cityMatricesLocation = gl.getUniformLocation(resources.program, 'u_cityMatrices');
	const overlapCandidatesLocation = gl.getUniformLocation(resources.program, 'u_overlapCandidates');
	const overlapCandidateCountsLocation = gl.getUniformLocation(resources.program, 'u_overlapCandidateCounts');
	const rawConeRimEcefLocation = gl.getUniformLocation(resources.program, 'u_rawConeRimEcef');
	const cityPairInvariantsLocation = gl.getUniformLocation(resources.program, 'u_cityPairInvariants');
	const coneAlphaRadiansLocation = gl.getUniformLocation(resources.program, 'u_coneAlphaRadians');
	if (
		!cityMatricesLocation ||
		!overlapCandidatesLocation ||
		!overlapCandidateCountsLocation ||
		!rawConeRimEcefLocation ||
		!cityPairInvariantsLocation ||
		!coneAlphaRadiansLocation
	) {
		throw new Error('WebGL2 ciseled cones uniform lookup failed');
	}
	bindGlTextureSamplers(gl, [
		{ unit: 0, texture: resources.cityMatricesTexture, uniformLocation: cityMatricesLocation },
		{ unit: 1, texture: resources.overlapCandidatesTexture, uniformLocation: overlapCandidatesLocation },
		{ unit: 2, texture: resources.overlapCandidateCountsTexture, uniformLocation: overlapCandidateCountsLocation },
		{ unit: 3, texture: resources.rawConeRimEcefTexture, uniformLocation: rawConeRimEcefLocation },
		{ unit: 4, texture: resources.cityPairInvariantsTexture, uniformLocation: cityPairInvariantsLocation },
		{ unit: 5, texture: resources.coneAlphaRadiansTexture, uniformLocation: coneAlphaRadiansLocation },
	]);
}
