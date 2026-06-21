import { Color3, StandardMaterial } from '@babylonjs/core';

/** Shared material configuration for Babylon app overlays and meshes. */
export interface AppMaterialOptions {
	readonly diffuseColor: readonly [number, number, number];
	readonly emissiveScale?: number;
	readonly alpha?: number;
	readonly backFaceCulling?: boolean;
	readonly disableLighting?: boolean;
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
	if (options.backFaceCulling !== undefined) {
		material.backFaceCulling = options.backFaceCulling;
	}
	material.disableLighting = options.disableLighting ?? true;
}
