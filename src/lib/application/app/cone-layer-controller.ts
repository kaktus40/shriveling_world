import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { DataBuffer } from '@babylonjs/core/Buffers/dataBuffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { PreparedDatasetWithTimeline } from '$lib/domain/data';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import type { FinalConeRestrictionMode } from '$lib/domain/precompute';
import { projectAppGeographicPoint } from './projection';
import type { PersistentLayerController, RebuildTier } from './persistent-layers';
import type { CitySettings } from './city-settings';
import { computeCones } from './cone-finalization';
import { prepareDatasetContext, type DatasetComputeContext } from '$lib/domain/pipeline';

export interface ConeMeshDescriptor {
	readonly name: string;
	readonly cityIndex: number;
	readonly cityName: string;
	readonly azimuthSampleCount: number;
	readonly apex: readonly [number, number, number];
	readonly rimPoints: readonly (readonly [number, number, number])[];
	readonly uvs: Float32Array;
	readonly color: readonly [number, number, number];
	readonly opacity: number;
	readonly nativeGeometryBuffer?: DataBuffer;
	readonly nativeGeometryByteOffset?: number;
	readonly nativeUvBuffer?: DataBuffer;
	readonly nativeUvByteOffset?: number;
}

export interface ConeMeshController {
	update(cones: readonly ConeMeshDescriptor[]): void;
	dispose(): void;
	readonly meshCount: number;
}

function createConeIndices(azimuthSampleCount: number): Uint32Array {
	const indices = new Uint32Array(azimuthSampleCount * 3);
	for (let i = 0; i < azimuthSampleCount; i += 1) {
		const offset = i * 3;
		indices[offset] = 0;
		indices[offset + 1] = i + 1;
		indices[offset + 2] = ((i + 1) % azimuthSampleCount) + 1;
	}
	return indices;
}

function applyConeMaterial(material: StandardMaterial, color: readonly [number, number, number], opacity: number): void {
	material.diffuseColor = new Color3(color[0], color[1], color[2]);
	material.alpha = opacity;
}

function buildConePositions(
	azimuthSampleCount: number,
	apex: readonly [number, number, number],
	rimPoints: readonly (readonly [number, number, number])[],
): Float32Array {
	const positions = new Float32Array((azimuthSampleCount + 1) * 3);
	positions[0] = apex[0];
	positions[1] = apex[1];
	positions[2] = apex[2];
	for (let i = 0; i < azimuthSampleCount; i += 1) {
		const offset = (i + 1) * 3;
		positions[offset] = rimPoints[i][0];
		positions[offset + 1] = rimPoints[i][1];
		positions[offset + 2] = rimPoints[i][2];
	}
	return positions;
}

function applyNativeAttributeBuffer(
	engine: import('@babylonjs/core/Engines/abstractEngine').AbstractEngine,
	mesh: Mesh,
	dataBuffer: DataBuffer,
	kind: string,
	byteOffset: number,
	stride: number,
	size: number,
): void {
	const vertexBuffer = new VertexBuffer(engine, dataBuffer, kind, false, undefined, stride, false, byteOffset, size, undefined, false, true);
	mesh.setVerticesBuffer(vertexBuffer);
}

interface ConeMeshState {
	readonly mesh: Mesh;
	readonly material: StandardMaterial;
	azimuthSampleCount: number;
}

export function createConeMeshController(scene: Scene): ConeMeshController {
	const meshes = new Map<string, ConeMeshState>();

	function disposeAll(): void {
		for (const state of meshes.values()) {
			state.mesh.dispose();
			state.material.dispose();
		}
		meshes.clear();
	}

	function createOrUpdate(descriptor: ConeMeshDescriptor): void {
		const { name, azimuthSampleCount, apex, rimPoints, uvs, color, opacity } = descriptor;
		if (azimuthSampleCount < 3 || rimPoints.length < 3) return;
		const expectedUvLength = (azimuthSampleCount + 1) * 2;
		const safeUvs = descriptor.nativeUvBuffer ? new Float32Array(expectedUvLength) : (uvs.length === expectedUvLength ? uvs : new Float32Array(expectedUvLength));

		const existing = meshes.get(name);
		const indices = createConeIndices(azimuthSampleCount);

		if (existing && existing.azimuthSampleCount === azimuthSampleCount) {
			applyConeMaterial(existing.material, color, opacity);
			const vertexData = new VertexData();
			vertexData.positions = Array.from(buildConePositions(azimuthSampleCount, apex, rimPoints));
			vertexData.indices = Array.from(indices);
			vertexData.uvs = Array.from(safeUvs);
			vertexData.applyToMesh(existing.mesh, true);
			if (descriptor.nativeGeometryBuffer) {
				applyNativeAttributeBuffer(scene.getEngine(), existing.mesh, descriptor.nativeGeometryBuffer, VertexBuffer.PositionKind, descriptor.nativeGeometryByteOffset ?? 0, 16, 3);
			}
			if (descriptor.nativeUvBuffer) {
				applyNativeAttributeBuffer(scene.getEngine(), existing.mesh, descriptor.nativeUvBuffer, VertexBuffer.UVKind, descriptor.nativeUvByteOffset ?? 0, 8, 2);
			}
			existing.mesh.visibility = opacity;
			existing.mesh.refreshBoundingInfo();
			return;
		}

		if (existing) {
			existing.mesh.dispose();
			existing.material.dispose();
			meshes.delete(name);
		}

		const mesh = new Mesh(name, scene);
		mesh.isPickable = true;
		mesh.metadata = { coneCityIndex: descriptor.cityIndex };
		mesh.setIndices(indices);

		const positions = buildConePositions(azimuthSampleCount, apex, rimPoints);

		const vertexData = new VertexData();
		vertexData.positions = Array.from(positions);
		vertexData.indices = Array.from(indices);
		vertexData.uvs = Array.from(safeUvs);
		vertexData.applyToMesh(mesh, false);
		if (descriptor.nativeGeometryBuffer) {
			applyNativeAttributeBuffer(scene.getEngine(), mesh, descriptor.nativeGeometryBuffer, VertexBuffer.PositionKind, descriptor.nativeGeometryByteOffset ?? 0, 16, 3);
		}
		if (descriptor.nativeUvBuffer) {
			applyNativeAttributeBuffer(scene.getEngine(), mesh, descriptor.nativeUvBuffer, VertexBuffer.UVKind, descriptor.nativeUvByteOffset ?? 0, 8, 2);
		}

		const material = new StandardMaterial(`ConeMaterial-${name}`, scene);
		applyConeMaterial(material, color, opacity);
		mesh.material = material;
		mesh.visibility = opacity;

		meshes.set(name, { mesh, material, azimuthSampleCount });
	}

	return {
		update(cones: readonly ConeMeshDescriptor[]): void {
			const nextNames = new Set(cones.map((c) => c.name));
			for (const [name, state] of meshes.entries()) {
				if (!nextNames.has(name)) {
					state.mesh.dispose();
					state.material.dispose();
					meshes.delete(name);
				}
			}
			for (const cone of cones) {
				createOrUpdate(cone);
			}
		},
		dispose(): void {
			disposeAll();
		},
		get meshCount(): number {
			return meshes.size;
		},
	};
}

type CityArtifact = {
	readonly cityIndex: number;
	readonly cityName: string;
	marker: Mesh;
	label: Mesh;
};

export interface ConeLayerBuildDescriptor {
	readonly preparedDataset: PreparedDatasetWithTimeline;
	readonly year: number | null;
	readonly angularPrecisionDeg: number;
	readonly sectorCount: number;
	readonly neighborLimit: number;
	readonly stabilityLimit: number;
	readonly restrictionMode: FinalConeRestrictionMode;
	readonly coneLengthMeters: number;
	readonly coneVisible: boolean;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly citySettings: CitySettings;
	readonly coneGpuEngine: ConeGpuEngine | null;
	readonly ctx?: DatasetComputeContext;
}

export type ConeLayerReplayInput = ConeLayerBuildDescriptor;

function buildFallbackConeDescriptor(
	descriptor: ConeLayerBuildDescriptor,
	city: PreparedDatasetWithTimeline['cities'][number],
): ConeMeshDescriptor {
	const [x, y, z] = projectAppGeographicPoint(
		city.longitudeRadians,
		city.latitudeRadians,
		0,
		descriptor.projectionStart,
		descriptor.projectionEnd,
		descriptor.projectionPercent,
		descriptor.projectionStartSettings,
		descriptor.projectionEndSettings,
	);
	const apex = new Vector3(x, y, z);
	const rimPoints: [number, number, number][] = [
		[apex.x + 0.05, apex.y, apex.z],
		[apex.x, apex.y + 0.05, apex.z],
		[apex.x - 0.05, apex.y, apex.z],
	];
	return {
		name: `fallback-cone-${city.code}`,
		cityIndex: city.cityIndex,
		cityName: city.name,
		azimuthSampleCount: 3,
		apex: [apex.x, apex.y, apex.z],
		rimPoints,
		uvs: new Float32Array([0.5, 1, 0, 0, 0.5, 0, 1, 0]),
		color: [0.9, 0.7, 0.32],
		opacity: 0.68,
	};
}

function createLabelPlane(scene: Scene, text: string, position: Vector3): Mesh {
	const plane = MeshBuilder.CreatePlane(`city-label-${text}`, { width: 0.65, height: 0.18 }, scene);
	plane.position = position.clone().add(new Vector3(0, 0.1, 0));
	plane.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
	plane.isPickable = false;

	const material = new StandardMaterial(`city-label-material-${text}`, scene);
	material.backFaceCulling = false;
	material.disableLighting = true;
	material.emissiveColor = Color3.White();
	material.diffuseColor = Color3.White();

	const texture = new DynamicTexture(`city-label-texture-${text}`, { width: 512, height: 128 }, scene, false);
	texture.hasAlpha = true;
	texture.drawText(text, null, 92, 'bold 64px Inter, Segoe UI, sans-serif', '#eaf7f7', 'transparent', true, true);
	material.diffuseTexture = texture;
	plane.material = material;
	return plane;
}

function disposeCityArtifacts(artifacts: CityArtifact[]): void {
	for (const artifact of artifacts) {
		artifact.label.dispose(true, true);
		artifact.marker.dispose(true, true);
	}
}

function syncCityArtifacts(scene: Scene, current: CityArtifact[], descriptors: readonly ConeMeshDescriptor[]): CityArtifact[] {
	const nextArtifacts = new Map<number, CityArtifact>();
	const nextDescriptors = new Map<number, ConeMeshDescriptor>(descriptors.map((descriptor) => [descriptor.cityIndex, descriptor] as const));

	for (const artifact of current) {
		const nextDescriptor = nextDescriptors.get(artifact.cityIndex);
		if (!nextDescriptor) {
			artifact.label.dispose(true, true);
			artifact.marker.dispose(true, true);
			continue;
		}
		const nextPosition = new Vector3(nextDescriptor.apex[0], nextDescriptor.apex[1], nextDescriptor.apex[2]);
		artifact.marker.position = nextPosition;
		artifact.label.position = nextPosition.clone().add(new Vector3(0, 0.1, 0));
		nextArtifacts.set(artifact.cityIndex, artifact);
	}

	for (const descriptor of descriptors) {
		if (nextArtifacts.has(descriptor.cityIndex)) {
			continue;
		}
		const position = new Vector3(descriptor.apex[0], descriptor.apex[1], descriptor.apex[2]);
		const marker = MeshBuilder.CreateSphere(`city-marker-${descriptor.cityName}`, { diameter: 0.05, segments: 12 }, scene);
		marker.position = position;
		marker.isPickable = false;
		const markerMaterial = new StandardMaterial(`city-marker-material-${descriptor.cityName}`, scene);
		markerMaterial.diffuseColor = new Color3(0.31, 0.85, 0.8);
		markerMaterial.emissiveColor = new Color3(0.12, 0.55, 0.52);
		marker.material = markerMaterial;
		const label = createLabelPlane(scene, descriptor.cityName, position);
		nextArtifacts.set(descriptor.cityIndex, { cityIndex: descriptor.cityIndex, cityName: descriptor.cityName, marker, label });
	}

	return Array.from(nextArtifacts.values());
}

export interface ConeLayerController extends PersistentLayerController<ConeLayerBuildDescriptor, ConeLayerReplayInput> {
	readonly cityCount: number;
	readonly cityMeshCount: number;
}

export function createConeLayerController(scene: Scene): ConeLayerController {
	const coneController = createConeMeshController(scene);
	let cityArtifacts: CityArtifact[] = [];
	let runtimeDescriptor: ConeLayerBuildDescriptor | null = null;
	let ready = false;

	function updateCityArtifacts(descriptors: readonly ConeMeshDescriptor[], visible: boolean): void {
		if (!visible) {
			disposeCityArtifacts(cityArtifacts);
			cityArtifacts = [];
			return;
		}
		cityArtifacts = syncCityArtifacts(scene, cityArtifacts, descriptors);
	}

	async function computeSafeDescriptors(
		descriptor: ConeLayerBuildDescriptor,
		phase: 'build' | 'replay',
	): Promise<readonly ConeMeshDescriptor[]> {
		if (descriptor.year === null) {
			return [];
		}
		let descriptors: readonly ConeMeshDescriptor[] = [];
		try {
			descriptors = await computeCones({
				preparedDataset: descriptor.preparedDataset,
				year: descriptor.year,
				angularPrecisionDeg: descriptor.angularPrecisionDeg,
				sectorCount: descriptor.sectorCount,
				neighborLimit: descriptor.neighborLimit,
				restrictionMode: descriptor.restrictionMode,
				coneLengthMeters: descriptor.coneLengthMeters,
				projectionStart: descriptor.projectionStart,
				projectionEnd: descriptor.projectionEnd,
				projectionPercent: descriptor.projectionPercent,
				projectionStartSettings: descriptor.projectionStartSettings,
				projectionEndSettings: descriptor.projectionEndSettings,
			}, descriptor.coneGpuEngine, (descriptor as any).ctx);
		} catch (error) {
			console.warn(`Cone compute failed during ${phase}, using fallback descriptors`, error);
		}

		return descriptors.length > 0
			? descriptors
			: descriptor.preparedDataset.cities.length > 0
				? [buildFallbackConeDescriptor(descriptor, descriptor.preparedDataset.cities[0])]
				: [];
	}

	function applyConeDescriptors(descriptor: ConeLayerBuildDescriptor, descriptors: readonly ConeMeshDescriptor[]): void {
		runtimeDescriptor = descriptor;
		coneController.update(descriptor.coneVisible ? descriptors : []);
		updateCityArtifacts(descriptors, descriptor.citySettings.visible);
		ready = true;
	}

	async function build(descriptor: ConeLayerBuildDescriptor, _scene: Scene): Promise<void> {
		runtimeDescriptor = descriptor;
		ready = false;
		coneController.update([]);
		disposeCityArtifacts(cityArtifacts);
		cityArtifacts = [];
		if (descriptor.year === null) {
			updateCityArtifacts([], descriptor.citySettings.visible);
			ready = true;
			return;
		}
		const safeDescriptors = await computeSafeDescriptors(descriptor, 'build');
		applyConeDescriptors(descriptor, safeDescriptors);
	}

	async function replay(input: ConeLayerReplayInput, tier: RebuildTier): Promise<void> {
		if (!runtimeDescriptor) {
			return;
		}
		const nextDescriptor = input;
		if (tier === 'reset') {
			dispose();
			return;
		}
		if (tier === 'topology') {
			await build(nextDescriptor, scene);
			return;
		}
		if (nextDescriptor.year === null) {
			coneController.update([]);
			updateCityArtifacts([], nextDescriptor.citySettings.visible);
			runtimeDescriptor = nextDescriptor;
			ready = true;
			return;
		}
		const safeDescriptors = await computeSafeDescriptors(nextDescriptor, 'replay');
		applyConeDescriptors(nextDescriptor, safeDescriptors);
	}

	function dispose(): void {
		coneController.dispose();
		disposeCityArtifacts(cityArtifacts);
		cityArtifacts = [];
		runtimeDescriptor = null;
		ready = false;
	}

	return {
		build,
		replay,
		dispose,
		get meshCount(): number {
			return coneController.meshCount;
		},
		get ready(): boolean {
			return ready;
		},
		get cityCount(): number {
			return cityArtifacts.length;
		},
		get cityMeshCount(): number {
			return cityArtifacts.length;
		},
	};
}
