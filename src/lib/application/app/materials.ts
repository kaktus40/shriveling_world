import { Color3, Scene, StandardMaterial, Texture } from '@babylonjs/core';

/** Shared material configuration for Babylon app overlays and meshes. */
export interface AppMaterialOptions {
	readonly diffuseColor: readonly [number, number, number];
	readonly emissiveScale?: number;
	readonly alpha?: number;
	readonly backFaceCulling?: boolean;
	readonly disableLighting?: boolean;
	readonly texture?: Texture;
}

const earthTexturePath = '/assets/earthmap4k.jpg';
const earthTextureCache = new WeakMap<Scene, Texture>();

/** Returns the shared world map texture used by the app meshes. */
export function getAppEarthTexture(scene: Scene): Texture {
	const cached = earthTextureCache.get(scene);
	if (cached) {
		return cached;
	}
	const texture = new Texture(earthTexturePath, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
	texture.wrapU = Texture.WRAP_ADDRESSMODE;
	texture.wrapV = Texture.CLAMP_ADDRESSMODE;
	texture.anisotropicFilteringLevel = 4;
	earthTextureCache.set(scene, texture);
	return texture;
}

/** Applies the canonical app material settings to a Babylon standard material. */
export function applyAppStandardMaterial(material: StandardMaterial, options: AppMaterialOptions): void {
	const emissiveScale = options.emissiveScale ?? 0.35;
	material.diffuseColor.copyFromFloats(options.diffuseColor[0], options.diffuseColor[1], options.diffuseColor[2]);
	material.emissiveColor.copyFromFloats(
		options.diffuseColor[0] * emissiveScale,
		options.diffuseColor[1] * emissiveScale,
		options.diffuseColor[2] * emissiveScale,
	);
	material.specularColor = Color3.Black();
	material.alpha = options.alpha ?? 1;
	if (options.texture) {
		material.diffuseTexture = options.texture;
		material.emissiveTexture = options.texture;
	}
	if (options.backFaceCulling !== undefined) {
		material.backFaceCulling = options.backFaceCulling;
	}
	material.disableLighting = options.disableLighting ?? true;
}
