import type GeoJSON from 'geojson';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { DataBuffer } from '@babylonjs/core/Buffers/dataBuffer';
import type { CountryRenderPreGeometry } from '$lib/domain/geography';
import { degreesToRadians } from '$lib/domain/geography/geometry';
import { prepareBoundaryPrecompute } from '$lib/domain/geography/precompute';
import { createCountrySyntheticTexture } from '$lib/components/app/country-texture';
import type { ProjectionSettings, AppProjectionMode } from './projection';
import type { CountryComputeKernel, FinalCountriesDispatchResult, PreparedCountryContext } from '$lib/compute/backends/compute-backend';
import type { FinalCountryRuntimeProfile } from './country-finalization';
import { rebuildMeshTopology, type PersistentLayerController, type RebuildTier } from './persistent-layers';
import type { CountrySettings } from './country-settings';

export interface CountryLayerBuildDescriptor {
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly countryGeojson: GeoJSON.FeatureCollection | null;
	readonly profile: FinalCountryRuntimeProfile;
	readonly kernel: CountryComputeKernel | null;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly extrusionPercent: number;
	readonly countryMaterialOpacity: number;
	readonly countrySettings: CountrySettings;
}

export interface CountryLayerReplayInput {
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly extrusionPercent: number;
	readonly countryMaterialOpacity: number;
	readonly countrySettings: CountrySettings;
}

interface CountryMeshState {
	readonly mesh: Mesh;
	readonly source: CountryRenderPreGeometry;
}

interface CountryLayerRuntime {
	descriptor: Omit<CountryLayerBuildDescriptor, 'countryGeometries' | 'countrySettings'>;
	countryGeometries: readonly CountryRenderPreGeometry[];
	countrySettings: CountrySettings;
	scene: Scene;
	engine: AbstractEngine;
	context: PreparedCountryContext | null;
	contextSignature: string | null;
	material: StandardMaterial;
	texture: import('@babylonjs/core/Materials/Textures/dynamicTexture').DynamicTexture | null;
	meshes: CountryMeshState[];
	meshCount: number;
	ready: boolean;
	lastSettingsSignature: string;
}

function settingsSignature(settings: CountrySettings): string {
	return `${settings.interiorPointSpacingDegrees}|${settings.contourMaxSegmentDegrees}`;
}

function buildBounds(result: FinalCountriesDispatchResult, geometries: readonly CountryRenderPreGeometry[]): Float32Array[] {
	if (result.kind === 'float32') {
		const chunks: Float32Array[] = [];
		let offset = 0;
		for (const geometry of geometries) {
			chunks.push(result.data.subarray(offset, offset + geometry.vertices.length));
			offset += geometry.vertices.length;
		}
		return chunks;
	}

	const chunks: Float32Array[] = [];
	for (const geometry of geometries) {
		chunks.push(new Float32Array(geometry.vertices.length));
	}
	return chunks;
}

function applyNativePositionBuffer(
	engine: AbstractEngine,
	mesh: Mesh,
	dataBuffer: DataBuffer,
	byteOffset: number,
): void {
	const vertexBuffer = new VertexBuffer(
		engine,
		dataBuffer,
		VertexBuffer.PositionKind,
		false,
		undefined,
		12,
		false,
		byteOffset,
		3,
		undefined,
		false,
		true,
	);
	mesh.setVerticesBuffer(vertexBuffer);
}

function createMeshFromGeometry(
	scene: Scene,
	engine: AbstractEngine,
	material: StandardMaterial,
	geometry: CountryRenderPreGeometry,
	name: string,
	positions: Float32Array,
	result: FinalCountriesDispatchResult,
	byteOffset: number,
): Mesh {
	const mesh = new Mesh(name, scene);
	mesh.isPickable = false;
	mesh.renderingGroupId = 0;
	mesh.sideOrientation = Mesh.DOUBLESIDE;
	mesh.material = material;

	const vertexData = new VertexData();
	vertexData.positions = Array.from(positions);
	vertexData.indices = Array.from(geometry.indexes);
	vertexData.uvs = Array.from(geometry.uvs);
	vertexData.applyToMesh(mesh, false);
	mesh.refreshBoundingInfo(true);

	if (result.kind === 'native') {
		const nativeBuffer = result.bindableBuffer as { readonly dataBuffer: DataBuffer };
		applyNativePositionBuffer(engine, mesh, nativeBuffer.dataBuffer, byteOffset);
	}

	return mesh;
}

function updateMeshPositions(mesh: Mesh, positions: Float32Array): void {
	mesh.updateVerticesData(VertexBuffer.PositionKind, positions, false);
	mesh.refreshBoundingInfo(true);
}

function disposeRuntime(runtime: CountryLayerRuntime | null): void {
	if (!runtime) {
		return;
	}
	for (const meshState of runtime.meshes) {
		meshState.mesh.dispose(true, true);
	}
	runtime.material.dispose();
	runtime.texture?.dispose();
	runtime.meshes = [];
	runtime.meshCount = 0;
	runtime.ready = false;
	if (runtime.context && runtime.descriptor.kernel) {
		runtime.descriptor.kernel.dispose(runtime.context);
	}
	runtime.context = null;
	runtime.contextSignature = null;
}

function buildProjectionInput(descriptor: CountryLayerBuildDescriptor): CountryLayerReplayInput {
	return {
		projectionStart: descriptor.projectionStart,
		projectionEnd: descriptor.projectionEnd,
		projectionPercent: descriptor.projectionPercent,
		projectionStartSettings: descriptor.projectionStartSettings,
		projectionEndSettings: descriptor.projectionEndSettings,
		extrusionPercent: descriptor.extrusionPercent,
		countryMaterialOpacity: descriptor.countryMaterialOpacity,
		countrySettings: descriptor.countrySettings,
	};
}

async function dispatchCountryProjection(
	runtime: CountryLayerRuntime,
	input: CountryLayerReplayInput,
): Promise<FinalCountriesDispatchResult | null> {
	const kernel = runtime.descriptor.kernel;
	if (!kernel) {
		return null;
	}
	const signature = `${runtime.countryGeometries.length}|${runtime.countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0)}|${runtime.descriptor.profile}`;
	if (!runtime.context || runtime.contextSignature !== signature) {
		if (runtime.context) {
			kernel.dispose(runtime.context);
		}
		runtime.context = kernel.prepare(runtime.countryGeometries);
		runtime.contextSignature = signature;
	}
	if (!runtime.context) {
		return null;
	}
	return kernel.dispatch(runtime.context, {
		countryGeometries: runtime.countryGeometries,
		projectionStart: input.projectionStart,
		projectionEnd: input.projectionEnd,
		projectionPercent: input.projectionPercent,
		projectionStartSettings: input.projectionStartSettings,
		projectionEndSettings: input.projectionEndSettings,
		extrusionPercent: input.extrusionPercent,
	});
}

async function buildMaterial(scene: Scene, geojson: GeoJSON.FeatureCollection | null, opacity: number): Promise<{ material: StandardMaterial; texture: import('@babylonjs/core/Materials/Textures/dynamicTexture').DynamicTexture | null }> {
	const material = new StandardMaterial('country-material', scene);
	material.backFaceCulling = false;
	material.disableLighting = true;
	material.diffuseColor = Color3.White();
	material.emissiveColor = Color3.White();
	material.specularColor = Color3.Black();
	material.sideOrientation = Mesh.DOUBLESIDE;
	material.alpha = Math.max(0, Math.min(1, opacity));
	material.disableDepthWrite = false;

	const texture = geojson ? await createCountrySyntheticTexture(scene, geojson) : null;
	if (texture) {
		material.diffuseTexture = texture;
		material.emissiveTexture = texture;
	}

	return { material, texture };
}

async function rebuildTopology(
	runtime: CountryLayerRuntime,
	input: CountryLayerReplayInput,
): Promise<void> {
	if (!runtime.descriptor.countryGeojson) {
		return;
	}
	const boundary = await prepareBoundaryPrecompute(runtime.descriptor.countryGeojson, {
		countryExtrusionHeightMeters: 0.04,
		contourMaxSegmentRadians: degreesToRadians(input.countrySettings.contourMaxSegmentDegrees),
		interiorPointSpacingRadians: degreesToRadians(input.countrySettings.interiorPointSpacingDegrees),
	});
	runtime.countryGeometries = boundary.countryGeometries;
	runtime.countrySettings = input.countrySettings;
	runtime.lastSettingsSignature = settingsSignature(input.countrySettings);
	const result = await dispatchCountryProjection(runtime, input);
	if (!result) {
		return;
	}
	const positions = buildBounds(result, runtime.countryGeometries);
	if (runtime.meshes.length !== runtime.countryGeometries.length) {
		disposeRuntime(runtime);
		return;
	}
	let byteOffset = 0;
	for (let index = 0; index < runtime.meshes.length; index += 1) {
		const meshState = runtime.meshes[index];
		const geometry = runtime.countryGeometries[index];
		const positionChunk = positions[index];
		if (!meshState || !geometry || !positionChunk) {
			continue;
		}
		const vertexData = new VertexData();
		vertexData.positions = Array.from(positionChunk);
		vertexData.indices = Array.from(geometry.indexes);
		vertexData.uvs = Array.from(geometry.uvs);
		rebuildMeshTopology(meshState.mesh, vertexData);
		if (result.kind === 'native') {
			const nativeBuffer = result.bindableBuffer as { readonly dataBuffer: DataBuffer };
			applyNativePositionBuffer(runtime.engine, meshState.mesh, nativeBuffer.dataBuffer, byteOffset);
		}
		byteOffset += geometry.vertices.length * 4;
	}
}

export function createCountryLayerController(): PersistentLayerController<CountryLayerBuildDescriptor, CountryLayerReplayInput> {
	let runtime: CountryLayerRuntime | null = null;

	async function build(descriptor: CountryLayerBuildDescriptor, scene: Scene): Promise<void> {
		disposeRuntime(runtime);
		const { material, texture } = await buildMaterial(scene, descriptor.countryGeojson, descriptor.countryMaterialOpacity);
		const input = buildProjectionInput(descriptor);
		const descriptorBase: Omit<CountryLayerBuildDescriptor, 'countryGeometries' | 'countrySettings'> = {
			countryGeojson: descriptor.countryGeojson,
			profile: descriptor.profile,
			kernel: descriptor.kernel,
			projectionStart: descriptor.projectionStart,
			projectionEnd: descriptor.projectionEnd,
			projectionPercent: descriptor.projectionPercent,
			projectionStartSettings: descriptor.projectionStartSettings,
			projectionEndSettings: descriptor.projectionEndSettings,
			extrusionPercent: descriptor.extrusionPercent,
			countryMaterialOpacity: descriptor.countryMaterialOpacity,
		};
		const tempRuntime: CountryLayerRuntime = {
			descriptor: descriptorBase,
			countryGeometries: descriptor.countryGeometries,
			countrySettings: descriptor.countrySettings,
			scene,
			engine: scene.getEngine(),
			context: null,
			contextSignature: null,
			material,
			texture,
			meshes: [],
			meshCount: 0,
			ready: false,
			lastSettingsSignature: settingsSignature(descriptor.countrySettings),
		};
		const result = await dispatchCountryProjection(tempRuntime, input);
		if (!result) {
			runtime = tempRuntime;
			return;
		}
		const positions = buildBounds(result, descriptor.countryGeometries);
		const meshes: CountryMeshState[] = [];
		let byteOffset = 0;
		for (let index = 0; index < descriptor.countryGeometries.length; index += 1) {
			const geometry = descriptor.countryGeometries[index];
			const positionChunk = positions[index];
			if (!geometry || !positionChunk) {
				continue;
			}
			const mesh = createMeshFromGeometry(scene, scene.getEngine(), material, geometry, `country-${geometry.sourceFeatureId}-${geometry.sourceContourId}`, positionChunk, result, byteOffset);
			meshes.push({ mesh, source: geometry });
			byteOffset += geometry.vertices.length * 4;
		}
		tempRuntime.meshes = meshes;
		tempRuntime.meshCount = meshes.length;
		tempRuntime.ready = true;
		runtime = tempRuntime;
	}

	async function replay(input: CountryLayerReplayInput, tier: RebuildTier): Promise<void> {
		if (!runtime) {
			return;
		}
		runtime.material.alpha = Math.max(0, Math.min(1, input.countryMaterialOpacity));
		if (tier === 'reset') {
			dispose();
			return;
		}
		const nextSettingsSignature = settingsSignature(input.countrySettings);
		if (tier === 'topology' || nextSettingsSignature !== runtime.lastSettingsSignature) {
			await rebuildTopology(runtime, input);
			return;
		}
		const result = await dispatchCountryProjection(runtime, input);
		if (!result) {
			return;
		}
		if (result.kind === 'float32') {
			let offset = 0;
			for (const meshState of runtime.meshes) {
				const count = meshState.source.vertices.length;
				updateMeshPositions(meshState.mesh, result.data.subarray(offset, offset + count));
				offset += count;
			}
		}
	}

	function dispose(): void {
		disposeRuntime(runtime);
		runtime = null;
	}

	return {
		build,
		replay,
		dispose,
		get meshCount(): number {
			return runtime?.meshCount ?? 0;
		},
		get ready(): boolean {
			return runtime?.ready ?? false;
		},
	};
}
