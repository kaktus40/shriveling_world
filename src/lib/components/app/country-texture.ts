import type GeoJSON from 'geojson';
import { DynamicTexture, StandardMaterial } from '@babylonjs/core';

type BabylonScene = import('@babylonjs/core/scene').Scene;
type BabylonDynamicTexture = import('@babylonjs/core/Materials/Textures/dynamicTexture').DynamicTexture;
type BabylonStandardMaterial = import('@babylonjs/core/Materials/standardMaterial').StandardMaterial;

/** Options used to size a raster texture derived from country GeoJSON data. */
export interface CountryTextureOptions {
	readonly width?: number;
	readonly height?: number;
}

/** Options used to compose the synthetic country texture contract. */
export interface CountryTextureMixOptions {
	readonly earthMapUrl?: string;
	readonly mixRatio?: number;
	readonly width?: number;
	readonly height?: number;
}

/** Options used to build the standalone country boundary material. */
export interface BoundaryMaterialOptions {
	readonly mixRatio?: number;
}

function clamp01(value: number): number {
	return Math.max(0, Math.min(1, value));
}

function hashString(value: string): number {
	let hash = 0;
	for (let index = 0; index < value.length; index += 1) {
		hash = (hash << 5) - hash + value.charCodeAt(index);
		hash |= 0;
	}
	return Math.abs(hash);
}

/** Returns a stable feature key used to derive texture colors. */
function featureKey(feature: GeoJSON.Feature, index: number): string {
	return typeof feature.properties?.ADM0_A3 === 'string'
		? feature.properties.ADM0_A3
		: typeof feature.properties?.name === 'string'
			? feature.properties.name
			: typeof feature.properties?.NAME === 'string'
				? feature.properties.NAME
				: `country-${index}`;
}

/** Derives a deterministic fill color from a GeoJSON feature. */
function featureColor(feature: GeoJSON.Feature, index: number): string {
	const hash = hashString(featureKey(feature, index));
	const hue = hash % 360;
	const saturation = 55 + (hash % 18);
	const lightness = 42 + (hash % 12);
	return `hsl(${hue} ${saturation}% ${lightness}%)`;
}

/** Loads one image element for texture compositing. */
function loadImage(source: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.crossOrigin = 'anonymous';
		image.decoding = 'async';
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error(`Unable to load country texture image: ${source}`));
		image.src = source;
	});
}

/** Projects longitude/latitude radians to raster coordinates. */
function projectLongitudeLatitudeToCanvas(
	longitudeRadians: number,
	latitudeRadians: number,
	width: number,
	height: number,
): readonly [number, number] {
	const longitudeDegrees = (longitudeRadians * 180) / Math.PI;
	const latitudeDegrees = (latitudeRadians * 180) / Math.PI;
	const x = ((longitudeDegrees + 180) / 360) * width;
	const y = ((90 - latitudeDegrees) / 180) * height;
	return [x, y];
}

/** Draws one polygon ring into the country raster canvas. */
function drawRing(
	context: CanvasRenderingContext2D,
	ring: readonly GeoJSON.Position[],
	width: number,
	height: number,
): void {
	if (ring.length === 0) {
		return;
	}

	context.beginPath();
	const firstPosition = ring[0] ?? [0, 0];
	const [firstLongitude = 0, firstLatitude = 0] = firstPosition;
	const [firstX, firstY] = projectLongitudeLatitudeToCanvas(firstLongitude, firstLatitude, width, height);
	context.moveTo(firstX, firstY);
	for (let index = 1; index < ring.length; index += 1) {
		const position = ring[index];
		if (!position) {
			continue;
		}
		const [longitude = 0, latitude = 0] = position;
		const [x, y] = projectLongitudeLatitudeToCanvas(longitude, latitude, width, height);
		context.lineTo(x, y);
	}
	context.closePath();
}

/** Draws one filled polygon with even-odd fill behavior. */
function drawPolygon(
	context: CanvasRenderingContext2D,
	polygon: readonly GeoJSON.Position[][],
	width: number,
	height: number,
): void {
	if (polygon.length === 0) {
		return;
	}

	context.beginPath();
	for (const ring of polygon) {
		drawRing(context, ring, width, height);
	}
	context.fill('evenodd');
	context.stroke();
}

/** Builds a colored country fill texture from the input GeoJSON. */
function drawCountryRaster(
	context: CanvasRenderingContext2D,
	geojson: GeoJSON.FeatureCollection,
	width: number,
	height: number,
): void {
	context.save();
	context.lineJoin = 'round';
	context.lineCap = 'round';
	context.lineWidth = Math.max(1.2, Math.min(width, height) * 0.0012);

	geojson.features.forEach((feature, index) => {
		const geometry = feature.geometry;
		if (!geometry) {
			return;
		}

		context.fillStyle = featureColor(feature, index);
		context.strokeStyle = 'rgba(250, 248, 245, 0.78)';

		if (geometry.type === 'Polygon') {
			drawPolygon(context, geometry.coordinates, width, height);
		} else if (geometry.type === 'MultiPolygon') {
			for (const polygon of geometry.coordinates) {
				drawPolygon(context, polygon, width, height);
			}
		}
	});

	context.restore();
}

/** Builds the high-contrast overlay used by the country material. */
function drawBoundaryMaterialTexture(
	context: CanvasRenderingContext2D,
	geojson: GeoJSON.FeatureCollection,
	width: number,
	height: number,
): void {
	const semiHeight = height / 2;
	const longLat2XY = semiHeight / 90;

	context.fillStyle = '#EBDEDEAF';
	context.fillRect(0, 0, width, height);
	context.lineWidth = 2;

	geojson.features.forEach((feature, index) => {
		const geometry = feature.geometry;
		if (!geometry) {
			return;
		}
		const name = featureKey(feature, index);
		const coordinates =
			geometry.type === 'Polygon'
				? [geometry.coordinates]
				: geometry.type === 'MultiPolygon'
					? geometry.coordinates
					: [[[[]]]];

		coordinates.forEach((polygons) => {
			let xMin = Infinity;
			let xMax = -Infinity;
			let yMin = Infinity;
			let yMax = -Infinity;
			const hue = Math.floor((hashString(name) % 360) + 0.5);
			const saturation = Math.floor((hashString(`${name}:s`) % 100) + 0.5);
			const lightness = Math.floor((hashString(`${name}:l`) % 100) + 0.5);
			const contain = `hsl(${hue},${saturation}%,${lightness}%)`;
			context.strokeStyle = contain;
			polygons.forEach((polygon) => {
				const points = polygon.map((point) => {
					const [longitude, latitude] = point;
					const x = longitude * longLat2XY + 2 * semiHeight;
					const y = -latitude * longLat2XY + semiHeight;
					xMin = xMin > x ? x : xMin;
					xMax = xMax < x ? x : xMax;
					yMin = yMin > y ? y : yMin;
					yMax = yMax < y ? y : yMax;
					return { x, y };
				});
				if (points.length === 0) {
					return;
				}
				context.beginPath();
				context.moveTo(points[0].x, points[0].y);
				for (let i = 1; i < points.length; i += 1) {
					const point = points[i];
					context.lineTo(point.x, point.y);
				}
				context.closePath();
				context.stroke();
				context.fillStyle = contain;
				context.fill();
			});
			const deltaX = xMax - xMin;
			const deltaY = yMax - yMin;
			context.font = `${Math.max(12, deltaX / 4)}px/${Math.max(12, deltaY / 2)}px serif`;
			context.fillStyle = `hsl(${(hue + 180) % 360},${saturation}%,${lightness}%)`;
			if (deltaX > semiHeight / 100 && deltaY > semiHeight / 100) {
				context.fillText(name, xMin + deltaX / 4, yMax - deltaY / 2, deltaX / 2);
			}
		});
	});
}

function drawBoundaryOverlayTexture(
	context: CanvasRenderingContext2D,
	geojson: GeoJSON.FeatureCollection,
	width: number,
	height: number,
): void {
	const semiHeight = height / 2;
	const longLat2XY = semiHeight / 90;

	context.clearRect(0, 0, width, height);
	context.lineJoin = 'round';
	context.lineCap = 'round';
	context.fillStyle = 'rgba(0, 0, 0, 0)';
	context.lineWidth = 3.5;

	geojson.features.forEach((feature, index) => {
		const geometry = feature.geometry;
		if (!geometry) {
			return;
		}
		const name = featureKey(feature, index);
		const coordinates =
			geometry.type === 'Polygon'
				? [geometry.coordinates]
				: geometry.type === 'MultiPolygon'
					? geometry.coordinates
					: [[[[]]]];

		coordinates.forEach((polygons) => {
			polygons.forEach((polygon) => {
				const points = polygon.map((point) => {
					const [longitude, latitude] = point;
					const x = longitude * longLat2XY + 2 * semiHeight;
					const y = -latitude * longLat2XY + semiHeight;
					return { x, y };
				});
				if (points.length === 0) {
					return;
				}
				context.beginPath();
				context.moveTo(points[0].x, points[0].y);
				for (let i = 1; i < points.length; i += 1) {
					const point = points[i];
					context.lineTo(point.x, point.y);
				}
				context.closePath();
				context.strokeStyle = 'rgba(0, 0, 0, 0.95)';
				context.stroke();
				context.lineWidth = 1.6;
				context.strokeStyle = 'rgba(255, 255, 255, 0.96)';
				context.stroke();
			});
		});
	});
}

/** Creates a Babylon dynamic texture from a drawing callback. */
function createCanvasTexture(
	scene: BabylonScene,
	name: string,
	width: number,
	height: number,
	draw: (context: CanvasRenderingContext2D, textureWidth: number, textureHeight: number) => void,
): Promise<BabylonDynamicTexture> {
	return import('@babylonjs/core/Materials/Textures/dynamicTexture').then(({ DynamicTexture }) => {
		const texture = new DynamicTexture(name, { width, height }, scene, false);
		const context = texture.getContext() as unknown as CanvasRenderingContext2D;
		context.clearRect(0, 0, width, height);
		draw(context, width, height);
		texture.update(false);
		return texture;
	});
}

/** Creates a colored countries texture from GeoJSON boundaries. */
export async function createCountryBoundaryTexture(
	scene: BabylonScene,
	geojson: GeoJSON.FeatureCollection,
	options: CountryTextureOptions = {},
): Promise<BabylonDynamicTexture> {
	const { height = 1024, width = 2048 } = options;
	return createCanvasTexture(scene, 'app-country-boundary-texture', width, height, (context, textureWidth, textureHeight) => {
		drawCountryRaster(context, geojson, textureWidth, textureHeight);
	});
}

/** Creates an earth-map texture for Babylon country meshes. */
export async function createEarthMapTexture(
	scene: BabylonScene,
	earthMapUrl = '/assets/earthmap4k.jpg',
	options: CountryTextureOptions = {},
): Promise<BabylonDynamicTexture> {
	const { height = 1024, width = 2048 } = options;
	const { DynamicTexture } = await import('@babylonjs/core/Materials/Textures/dynamicTexture');
	const texture = new DynamicTexture('app-country-earthmap-texture', { width, height }, scene, false);
	const context = texture.getContext() as unknown as CanvasRenderingContext2D;
	const image = await loadImage(earthMapUrl);

	context.clearRect(0, 0, width, height);
	context.drawImage(image, 0, 0, width, height);
	texture.update(false);
	return texture;
}

/**
 * Creates the canonical country material texture by compositing the earth map
 * and the boundary overlay. Babylon country meshes consume this texture as
 * their single material contract.
 */
export async function createCountrySyntheticTexture(
	scene: BabylonScene,
	geojson: GeoJSON.FeatureCollection,
	options: CountryTextureMixOptions = {},
): Promise<BabylonDynamicTexture> {
	const {
		earthMapUrl = '/assets/earthmap4k.jpg',
		height = 1024,
		width = 2048,
	} = options;
	const earthMapTexture = await createEarthMapTexture(scene, earthMapUrl, { width, height });
	const boundaryOverlayTexture = await createCountryBoundaryOverlayTexture(scene, geojson, { width, height });
	const { DynamicTexture } = await import('@babylonjs/core/Materials/Textures/dynamicTexture');
	const compositeTexture = new DynamicTexture('app-country-synthetic-texture', { width, height }, scene, false);
	const context = compositeTexture.getContext() as unknown as CanvasRenderingContext2D;

	context.clearRect(0, 0, width, height);
	context.drawImage(earthMapTexture.getContext().canvas as unknown as HTMLCanvasElement, 0, 0, width, height);
	context.drawImage(
		boundaryOverlayTexture.getContext().canvas as unknown as HTMLCanvasElement,
		0,
		0,
		width,
		height,
	);
	compositeTexture.update(false);
	earthMapTexture.dispose();
	boundaryOverlayTexture.dispose();
	return compositeTexture;
}

/** Creates a mixed earth-map and country-boundary texture for Babylon country meshes. */
export async function createCountryTextureMix(
	scene: BabylonScene,
	geojson: GeoJSON.FeatureCollection,
	options: CountryTextureMixOptions = {},
): Promise<BabylonDynamicTexture> {
	const {
		earthMapUrl = '/assets/earthmap4k.jpg',
		height = 1024,
		mixRatio = 0.42,
		width = 2048,
	} = options;
	const earthMapTexture = await createEarthMapTexture(scene, earthMapUrl, { width, height });
	const boundaryTexture = await createCountryBoundaryTexture(scene, geojson, { width, height });
	const { DynamicTexture } = await import('@babylonjs/core/Materials/Textures/dynamicTexture');
	const mixedTexture = new DynamicTexture('app-country-mix-texture', { width, height }, scene, false);
	const context = mixedTexture.getContext() as unknown as CanvasRenderingContext2D;

	context.clearRect(0, 0, width, height);
	context.globalAlpha = clamp01(1 - mixRatio);
	context.drawImage(earthMapTexture.getContext().canvas as unknown as HTMLCanvasElement, 0, 0, width, height);
	context.globalAlpha = clamp01(mixRatio);
	context.drawImage(boundaryTexture.getContext().canvas as unknown as HTMLCanvasElement, 0, 0, width, height);
	context.globalAlpha = 1;
	mixedTexture.update(false);
	earthMapTexture.dispose();
	boundaryTexture.dispose();
	return mixedTexture;
}

/** Creates the boundary texture/material used as an overlay for colored countries. */
export async function createCountryBoundaryMaterial(
	scene: BabylonScene,
	geojson: GeoJSON.FeatureCollection,
	options: BoundaryMaterialOptions = {},
): Promise<BabylonStandardMaterial> {
	const width = 2048;
	const height = 1024;
	const texture = new DynamicTexture('countryTextures', { height, width }, scene, false);
	const context = texture.getContext() as unknown as CanvasRenderingContext2D;
	drawBoundaryMaterialTexture(context, geojson, width, height);
	texture.update(false);

	const countriesMaterial = new StandardMaterial('countryBoundaries', scene);
	countriesMaterial.diffuseTexture = texture;
	countriesMaterial.emissiveTexture = texture;
	countriesMaterial.alpha = 1;
	countriesMaterial.transparencyMode = 1;
	countriesMaterial.backFaceCulling = false;
	countriesMaterial.freeze();
	return countriesMaterial;
}

/** Creates a transparent boundary overlay texture with white/black outline. */
export async function createCountryBoundaryOverlayTexture(
	scene: BabylonScene,
	geojson: GeoJSON.FeatureCollection,
	options: CountryTextureOptions = {},
): Promise<BabylonDynamicTexture> {
	const { height = 1024, width = 2048 } = options;
	return createCanvasTexture(scene, 'app-country-boundary-overlay-texture', width, height, (context, textureWidth, textureHeight) => {
		drawBoundaryOverlayTexture(context, geojson, textureWidth, textureHeight);
	});
}
