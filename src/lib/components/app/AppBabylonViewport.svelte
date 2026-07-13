<script lang="ts">
	import { onMount, tick } from 'svelte';
	import type GeoJSON from 'geojson';
	import {
		APP_DEFAULT_PROJECTION_SETTINGS,
		projectAppGeographicPoint,
		projectFinalCountries,
		disposeCountryFinalizationRuntime,
		computeCones,
		disposeConeFinalizationRuntime,
		type AppProjectionMode,
		type ProjectionSettings,
		type FinalCountriesResult,
	} from '$lib/application/app';
	import type { PreparedDataset } from '$lib/domain/data';
	import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
	import type { FinalCountries } from '$lib/domain/precompute';
	import type { BindableBuffer } from '$lib/compute/backends/types';
	import type { CountryComputeKernel } from '$lib/compute/backends/compute-backend';
	import { WebGpuComputeBackend } from '$lib/compute/backends/webgpu-backend';
	import { WebGl2ComputeBackend } from '$lib/compute/backends/webgl2-backend';
	import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
	import { createCountrySyntheticTexture } from './country-texture';
	import { createBabylonEngine, BabylonEngineRegistry } from '$lib/compute/backends/engine-factory';
	import type { BabylonEngineHandle } from '$lib/compute/backends/types';
	import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
	import { WebGpuConeGpuEngine } from '$lib/compute/backends/webgpu-cone';
	import { WebGl2ConeGpuEngine } from '$lib/compute/backends/webgl2-cone';
	import { createConeMeshController, type ConeMeshDescriptor, type ConeMeshController } from '$lib/application/app/cone-meshes';
	import { coneSettings } from '$lib/application/app/cone-settings';
	type BabylonEngine = import('@babylonjs/core/Engines/abstractEngine').AbstractEngine;
	type BabylonScene = import('@babylonjs/core/scene').Scene;
	type BabylonMesh = import('@babylonjs/core/Meshes/mesh').Mesh;

	export let dataset: PreparedDataset | null = null;
	export let activeYear: number | null = null;
	export let activeProjection: string | null = null;
	export let activeProfile: string | null = null;
	export let countryGeometries: readonly CountryRenderPreGeometry[] | null = null;
	export let projectionStart: AppProjectionMode = 'none';
	export let projectionEnd: AppProjectionMode = 'none';
	export let projectionPercent = 100;
	export let projectionStartSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	export let projectionEndSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	export let countryGeojson: GeoJSON.FeatureCollection | null = null;
	export let countryMaterialOpacity = 1;
	export let countryExtrusionPercent = 100;
	export let replayNonce = 0;

	type BabylonModule = {
		Scene: typeof import('@babylonjs/core/scene').Scene;
		ArcRotateCamera: typeof import('@babylonjs/core/Cameras/arcRotateCamera').ArcRotateCamera;
		HemisphericLight: typeof import('@babylonjs/core/Lights/hemisphericLight').HemisphericLight;
		MeshBuilder: typeof import('@babylonjs/core/Meshes/meshBuilder').MeshBuilder;
		Mesh: typeof import('@babylonjs/core/Meshes/mesh').Mesh;
		VertexData: typeof import('@babylonjs/core/Meshes/mesh.vertexData').VertexData;
		StandardMaterial: typeof import('@babylonjs/core/Materials/standardMaterial').StandardMaterial;
		DynamicTexture: typeof import('@babylonjs/core/Materials/Textures/dynamicTexture').DynamicTexture;
		Texture: typeof import('@babylonjs/core/Materials/Textures/texture').Texture;
		Color3: typeof import('@babylonjs/core/Maths/math.color').Color3;
		Color4: typeof import('@babylonjs/core/Maths/math.color').Color4;
		AbstractMesh: typeof import('@babylonjs/core/Meshes/abstractMesh').AbstractMesh;
		Vector3: typeof import('@babylonjs/core/Maths/math.vector').Vector3;
	};

	type CityArtifact = {
		marker: BabylonMesh;
		label: BabylonMesh;
	};

	type CountryArtifact = {
		mesh: BabylonMesh;
		source: CountryRenderPreGeometry;
	};

	const engineRegistry = new BabylonEngineRegistry();

	let host: HTMLElement | null = null;
	let canvas: HTMLCanvasElement | null = null;
	let engineHandle: BabylonEngineHandle | null = null;
	let engine: BabylonEngine | null = null;
	let currentProfile: string | null = null;
	let scene: BabylonScene | null = null;
	let babylon: BabylonModule | null = null;
	let sceneReady = false;
	let status = 'Babylon viewport warming up...';
	let webgl2Available = false;
	let webgl1Available = false;
	let webgl2Context: WebGL2RenderingContext | null = null;
	let countryLayerReady = false;
	let countryMaterial: import('@babylonjs/core/Materials/standardMaterial').StandardMaterial | null = null;
	let countryTexture: import('@babylonjs/core/Materials/Textures/dynamicTexture').DynamicTexture | null = null;
	let renderedDatasetKey: string | null = null;
	let renderedCityCount = 0;
	let cityArtifacts: CityArtifact[] = [];
	let countryArtifacts: CountryArtifact[] = [];
	let countryProjectionToken = 0;
	let resizeObserver: ResizeObserver | null = null;
	let lastCountryBufferSignature: string | null = null;
	let countryReplayCount = 0;
	let coneReplayCount = 0;
	let coneDescriptorCount = 0;
	let cancelled = false;
	let switchInProgress = false;
	let coneController: ConeMeshController | null = null;
	let selectedConeCityIndex: number | null = null;

	function disposeCityArtifacts(): void {
		for (const artifact of cityArtifacts) {
			artifact.label.dispose(true, true);
			artifact.marker.dispose(true, true);
		}
		cityArtifacts = [];
		renderedCityCount = 0;
	}

	function disposeCountryLayer(): void {
		countryProjectionToken += 1;
		disposeCountryFinalizationRuntime();
		for (const artifact of countryArtifacts) {
			artifact.mesh.dispose(true, true);
		}
		countryArtifacts = [];
		countryMaterial?.dispose();
		countryMaterial = null;
		countryTexture?.dispose();
		countryTexture = null;
		countryLayerReady = false;
		lastCountryBufferSignature = null;
		countryReplayCount = 0;
		currentNativeBuffer = null;
		activeKernel = null;
	}

	function signatureFromFloat32Array(values: Float32Array, sampleWindowSize = 12): string {
		const half = Math.floor(sampleWindowSize / 2);
		const headLimit = Math.min(half, values.length);
		const tailLimit = Math.min(half, values.length);
		const samples: number[] = [];
		for (let index = 0; index < headLimit; index += 1) {
			samples.push(Number((values[index] ?? 0).toFixed(4)));
		}
		const tailStart = Math.max(0, values.length - tailLimit);
		for (let index = 0; index < tailLimit; index += 1) {
			samples.push(Number((values[tailStart + index] ?? 0).toFixed(4)));
		}
		return `${values.length}:${samples.join(',')}`;
	}

	function recordCountryTransfer(values: Float32Array): void {
		lastCountryBufferSignature = signatureFromFloat32Array(values);
		countryReplayCount += 1;
	}

	function detectWebGlSupport(): { webgl2: boolean; webgl1: boolean } {
		const probeCanvas = document.createElement('canvas');
		const webgl2 = Boolean(
			probeCanvas.getContext('webgl2', {
				antialias: true,
				alpha: true,
				stencil: true,
				preserveDrawingBuffer: true,
			}),
		);
		const webgl1 = webgl2
			? true
			: Boolean(
					probeCanvas.getContext('webgl', {
						antialias: true,
						alpha: true,
						stencil: true,
						preserveDrawingBuffer: true,
					}) ?? probeCanvas.getContext('experimental-webgl'),
		);
		return { webgl2, webgl1 };
	}

	function getWebGl2Context(): WebGL2RenderingContext | null {
		return webgl2Context;
	}

	function resolveFinalCountryProfile(): 'webgl2' | 'webgpu' {
		if (activeProfile === 'webgpu' || activeProfile === 'webgl2') {
			return activeProfile;
		}
		return 'webgl2';
	}

	let currentNativeBuffer: BindableBuffer | null = null;
	let activeKernel: CountryComputeKernel | null = null;
	let coneGpuEngine: ConeGpuEngine | null = null;

	async function resolveFinalCountries(): Promise<FinalCountriesResult | null> {
		if (!countryGeometries || countryGeometries.length === 0) {
			return null;
		}

		const profile = resolveFinalCountryProfile();
		return projectFinalCountries({
			countryGeometries,
			datasetKey: dataset?.datasetKey ?? 'unknown',
			profile,
			projectionStart,
			projectionEnd,
			projectionPercent,
			projectionStartSettings,
			projectionEndSettings,
			extrusionPercent: countryExtrusionPercent,
			kernel: activeKernel,
		});
	}

	function warmSecondaryProfile(primaryProfile: string): void {
		if (typeof OffscreenCanvas === 'undefined' || typeof requestIdleCallback === 'undefined') return;
		const secondary: 'webgl2' | 'webgpu' = primaryProfile === 'webgpu' ? 'webgl2' : 'webgpu';
		requestIdleCallback(() => {
			try {
				const offscreen = new OffscreenCanvas(1, 1);
				void engineRegistry.obtain(secondary, offscreen);
			} catch {
				/* warm-up is optional */
			}
		}, { timeout: 3000 });
	}

	function disposeConeLayer(): void {
		coneController?.dispose();
		coneController = null;
		coneGpuEngine?.dispose();
		coneGpuEngine = null;
		disposeConeFinalizationRuntime();
		coneReplayCount = 0;
		coneDescriptorCount = 0;
	}

	function setupConeClickHandler(sceneInstance: BabylonScene): void {
		sceneInstance.onPointerDown = (_evt, pickResult) => {
			const cityIndex = pickResult?.pickedMesh?.metadata?.coneCityIndex;
			if (typeof cityIndex === 'number') {
				selectedConeCityIndex = cityIndex;
				status = `Selected cone city index: ${cityIndex}`;
			}
		};
	}

	async function switchProfile(newProfile: string): Promise<void> {
		if (switchInProgress || !canvas || !engine || !babylon || cancelled) return;
		switchInProgress = true;
		try {
			engine.stopRenderLoop();
			sceneReady = false;
			disposeCountryLayer();
			disposeCityArtifacts();
			disposeConeLayer();
			disposeCountryFinalizationRuntime();
			scene?.dispose();
			scene = null;

			await tick();

			if (newProfile === 'webgpu') {
				activeKernel = null;
				coneGpuEngine?.dispose();
				coneGpuEngine = null;
				engineRegistry.dispose('webgl2');
				const handle = await engineRegistry.reassign('webgpu', canvas);
				engineHandle = handle;
				engine = handle.engine;
				activeKernel = new WebGpuComputeBackend(engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine);
				coneGpuEngine = new WebGpuConeGpuEngine(engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine);
				webgl2Context = null;
			} else {
				activeKernel = null;
				coneGpuEngine?.dispose();
				coneGpuEngine = null;
				const contextOptions = {
					antialias: true,
					alpha: true,
					stencil: true,
					preserveDrawingBuffer: true,
				};
				webgl2Context = canvas.getContext('webgl2', contextOptions) as WebGL2RenderingContext | null;
				const webgl1Context = webgl2Context
					? null
					: (canvas.getContext('webgl', contextOptions) ??
							canvas.getContext('experimental-webgl', contextOptions)) as WebGLRenderingContext | null;
				if (!webgl2Context && !webgl1Context) {
					status = `Profile switch to ${newProfile} failed: no WebGL context.`;
					return;
				}
				engineRegistry.dispose('webgpu');
				const handle = await engineRegistry.reassign('webgl2', canvas);
				engineHandle = handle;
				engine = handle.engine;
				if (webgl2Context) {
					activeKernel = new WebGl2ComputeBackend(engine, webgl2Context);
					coneGpuEngine = new WebGl2ConeGpuEngine(engine, webgl2Context);
				}
			}

			scene = new babylon.Scene(engine);
			scene.clearColor = new babylon.Color4(0.02, 0.05, 0.07, 1);

			const camera = new babylon.ArcRotateCamera(
				'app-babylon-camera',
				Math.PI / 2.2,
				Math.PI / 2.7,
				3.3,
				babylon.Vector3.Zero(),
				scene,
			);
			camera.attachControl(canvas, true);
			camera.beta = Math.PI / 3.1;
			camera.lowerBetaLimit = 0.25;
			camera.upperBetaLimit = Math.PI - 0.25;
			camera.lowerRadiusLimit = 1.8;
			camera.upperRadiusLimit = 8;
			camera.wheelPrecision = 55;
			camera.panningSensibility = 0;

			const light = new babylon.HemisphericLight('app-babylon-light', new babylon.Vector3(0, 1, 0), scene);
			light.intensity = 0.95;

			status = newProfile === 'webgpu' ? 'Babylon scene ready on WebGPU.' : 'Babylon scene ready on WebGL2.';
			currentProfile = activeProfile;
			sceneReady = true;
			coneController = createConeMeshController(scene);
			setupConeClickHandler(scene);

			engine.runRenderLoop(() => {
				scene?.render();
			});

			if (!dataset) {
				void syncViewport(dataset);
			}
		} finally {
			switchInProgress = false;
		}
	}

	function createLabelPlane(
		babylonApi: BabylonModule,
		sceneInstance: BabylonScene,
		text: string,
		verticalOffset: number,
		position: { x: number; y: number; z: number },
	): BabylonMesh {
		const { MeshBuilder, StandardMaterial, DynamicTexture, Color3, Vector3, AbstractMesh } = babylonApi;

		const plane = MeshBuilder.CreatePlane(
			`city-label-${text}`,
			{
				width: 0.65,
				height: 0.18,
			},
			sceneInstance,
		);
		plane.position = new Vector3(position.x, position.y + verticalOffset, position.z);
		plane.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
		plane.isPickable = false;

		const material = new StandardMaterial(`city-label-material-${text}`, sceneInstance);
		material.backFaceCulling = false;
		material.disableLighting = true;
		material.emissiveColor = Color3.White();
		material.diffuseColor = Color3.White();

		const texture = new DynamicTexture(`city-label-texture-${text}`, { width: 512, height: 128 }, sceneInstance, false);
		texture.hasAlpha = true;
		texture.drawText(
			text,
			null,
			92,
			'bold 64px Inter, Segoe UI, sans-serif',
			'#eaf7f7',
			'transparent',
			true,
			true,
		);
		material.diffuseTexture = texture;
		plane.material = material;

		return plane;
	}

	function applyCountryMaterialOpacity(): void {
		if (!countryLayerReady || !countryMaterial) {
			return;
		}
		const opacity = Math.max(0, Math.min(1, countryMaterialOpacity));
		countryMaterial.alpha = opacity;
		status = `Rendering ${countryArtifacts.length} countries with synthetic country material opacity ${Math.round(
			opacity * 100,
		)}%.`;
	}

	function setupCountryLayer(bindableBuffer: BindableBuffer): void {
		if (bindableBuffer.kind !== 'native') return;
		if (!babylon || !engine) {
			return;
		}
		const { Mesh, VertexData, StandardMaterial, Color3 } = babylon;
		disposeCountryLayer();
		countryArtifacts = [];
		countryMaterial = new StandardMaterial('country-material', scene!);
		countryMaterial.backFaceCulling = false;
		countryMaterial.disableLighting = true;
		countryMaterial.diffuseColor = new Color3(1, 1, 1);
		countryMaterial.emissiveColor = new Color3(1, 1, 1);
		countryMaterial.specularColor = new Color3(0, 0, 0);
		countryMaterial.sideOrientation = Mesh.DOUBLESIDE;
		countryMaterial.alpha = Math.max(0, Math.min(1, countryMaterialOpacity));
		countryMaterial.disableDepthWrite = false;

		if (countryGeojson) {
			const pendingMaterial = countryMaterial;
			void createCountrySyntheticTexture(scene!, countryGeojson).then((texture) => {
				if (!countryMaterial || countryMaterial !== pendingMaterial) {
					texture.dispose();
					return;
				}
				countryTexture?.dispose();
				countryTexture = texture;
				countryMaterial.diffuseTexture = texture;
				countryMaterial.emissiveTexture = texture;
				applyCountryMaterialOpacity();
			});
		}

		const data = bindableBuffer.dataBuffer;
		const stride = 12;
		let byteOffset = 0;
		for (const source of countryGeometries!) {
			const vertexCount = source.vertices.length / 3;
			const vb = new VertexBuffer(
				engine,
				data,
				VertexBuffer.PositionKind,
				false,
				undefined,
				stride,
				false,
				byteOffset,
				3,
				undefined,
				false,
				true,
			);
			const vertexData = new VertexData();
			vertexData.indices = Array.from(source.indexes);
			vertexData.uvs = Array.from(source.uvs);
			const mesh = new Mesh(`country-${source.sourceFeatureId}-${source.sourceContourId}`, scene!);
			mesh.isPickable = false;
			mesh.renderingGroupId = 0;
			mesh.sideOrientation = Mesh.DOUBLESIDE;
			vertexData.applyToMesh(mesh, false);
			mesh.setVerticesBuffer(vb);
			mesh.material = countryMaterial;
			countryArtifacts.push({ mesh, source });
			byteOffset += vertexCount * stride;
		}
		countryLayerReady = true;
		applyCountryMaterialOpacity();
	}

	function updateCountryGeometrySlice(meshIndex: number, finalCountries: FinalCountries): void {
		const artifact = countryArtifacts[meshIndex];
		const source = artifact?.source;
		if (!artifact || !source || !babylon) {
			return;
		}
		const positionOffset = countryGeometries
			?.slice(0, meshIndex)
			.reduce((sum, geometry) => sum + geometry.vertices.length, 0) ?? 0;
		const nextPositions = finalCountries.countryVertexPositions.subarray(
			positionOffset,
			positionOffset + source.vertices.length,
		);
		artifact.mesh.updateVerticesData('position', nextPositions, true, false);
		artifact.mesh.refreshBoundingInfo(true);
		if (meshIndex === 0) {
			recordCountryTransfer(nextPositions);
		}
	}

	async function buildOrRefreshCountryLayer(forceRebuild = false): Promise<void> {
		if (!babylon || !scene || !countryGeometries || countryGeometries.length === 0) {
			return;
		}
		const revision = ++countryProjectionToken;
		let result: FinalCountriesResult | null;
		try {
			result = await resolveFinalCountries();
		} catch (error) {
			if (revision !== countryProjectionToken) {
				return;
			}
			status = `Country finalization failed: ${error instanceof Error ? error.message : String(error)}`;
			console.error('Country finalization failed', error);
			return;
		}
		if (!result || revision !== countryProjectionToken || !babylon || !scene) {
			return;
		}

		if (result.kind === 'native') {
			currentNativeBuffer = result.bindableBuffer;
			if (forceRebuild || countryArtifacts.length !== countryGeometries.length || !countryMaterial) {
				setupCountryLayer(result.bindableBuffer);
			}
			countryLayerReady = true;
			countryReplayCount += 1;
			status = `Rendering ${countryArtifacts.length} countries with a synthetic map texture (native).`;
			renderedDatasetKey = dataset?.datasetKey ?? null;
			const { vertexCount } = result.bindableBuffer.kind === 'native' ? result.bindableBuffer : { vertexCount: 0 };
			lastCountryBufferSignature = `native:${vertexCount}:${countryReplayCount}`;
			return;
		}

		currentNativeBuffer = null;
		const finalCountries = result.finalCountries;
		const { Mesh, StandardMaterial, Color3, VertexData } = babylon;
		if (forceRebuild || countryArtifacts.length !== countryGeometries.length || !countryMaterial) {
			if (!forceRebuild) {
				disposeCountryLayer();
			}
			countryArtifacts = [];
			countryMaterial = new StandardMaterial('country-material', scene);
			countryMaterial.backFaceCulling = false;
			countryMaterial.disableLighting = true;
			countryMaterial.diffuseColor = new Color3(1, 1, 1);
			countryMaterial.emissiveColor = new Color3(1, 1, 1);
			countryMaterial.specularColor = new Color3(0, 0, 0);
			countryMaterial.sideOrientation = Mesh.DOUBLESIDE;
			countryMaterial.alpha = Math.max(0, Math.min(1, countryMaterialOpacity));
			countryMaterial.disableDepthWrite = false;

			if (countryGeojson) {
				const pendingMaterial = countryMaterial;
				void createCountrySyntheticTexture(scene, countryGeojson).then((texture) => {
					if (!countryMaterial || countryMaterial !== pendingMaterial) {
						texture.dispose();
						return;
					}
					countryTexture?.dispose();
					countryTexture = texture;
					countryMaterial.diffuseTexture = texture;
					countryMaterial.emissiveTexture = texture;
					applyCountryMaterialOpacity();
				});
			}

			let positionOffset = 0;
			for (const source of countryGeometries) {
				const vertexData = new VertexData();
				const nextPositions = finalCountries.countryVertexPositions.subarray(
					positionOffset,
					positionOffset + source.vertices.length,
				);
				vertexData.positions = Array.from(nextPositions);
				vertexData.indices = Array.from(source.indexes);
				vertexData.uvs = Array.from(source.uvs);
				const mesh = new Mesh(`country-${source.sourceFeatureId}-${source.sourceContourId}`, scene);
				mesh.isPickable = false;
				mesh.renderingGroupId = 0;
				mesh.sideOrientation = Mesh.DOUBLESIDE;
				vertexData.applyToMesh(mesh, true);
				mesh.material = countryMaterial;
				countryArtifacts.push({ mesh, source });
				positionOffset += source.vertices.length;
			}
			countryLayerReady = true;
			status = `Rendering ${countryArtifacts.length} countries with a synthetic map texture.`;
			applyCountryMaterialOpacity();
			renderedDatasetKey = dataset?.datasetKey ?? null;
			return;
		}

		for (let index = 0; index < countryArtifacts.length; index += 1) {
			updateCountryGeometrySlice(index, finalCountries);
		}
		status = `Rendering ${countryArtifacts.length} countries with a synthetic map texture.`;
		renderedDatasetKey = dataset?.datasetKey ?? null;
	}

	function projectCityPosition(city: PreparedDataset['cities'][number]): { x: number; y: number; z: number } {
		const [x, y, z] = projectAppGeographicPoint(
			city.longitudeRadians,
			city.latitudeRadians,
			0,
			projectionStart,
			projectionEnd,
			projectionPercent,
			projectionStartSettings,
			projectionEndSettings,
		);
		return { x, y, z };
	}

	function updateCityArtifactPositions(currentDataset: PreparedDataset): void {
		if (!babylon || cityArtifacts.length !== currentDataset.cities.length) {
			return;
		}
		const { Vector3 } = babylon;

		for (let index = 0; index < currentDataset.cities.length; index += 1) {
			const city = currentDataset.cities[index];
			const artifact = cityArtifacts[index];
			if (!city || !artifact) {
				continue;
			}
			const position = projectCityPosition(city);
			artifact.marker.position = new Vector3(position.x, position.y, position.z);
			artifact.label.position = new Vector3(position.x, position.y + 0.1, position.z);
		}

		status = `Rendering ${currentDataset.cities.length} prepared cities in Babylon using ${activeProjection ?? 'Globe 3D'}.`;
		renderedDatasetKey = currentDataset.datasetKey;
		renderedCityCount = currentDataset.cities.length;
	}

	function createCityArtifacts(babylonApi: BabylonModule, sceneInstance: BabylonScene, currentDataset: PreparedDataset): void {
		const { MeshBuilder, StandardMaterial, Color3, Vector3 } = babylonApi;

		disposeCityArtifacts();

		for (const city of currentDataset.cities) {
			const position = projectCityPosition(city);
			const marker = MeshBuilder.CreateSphere(
				`city-marker-${city.code}`,
				{ diameter: 0.05, segments: 12 },
				sceneInstance,
			);
			marker.position = new Vector3(position.x, position.y, position.z);
			marker.isPickable = false;

			const markerMaterial = new StandardMaterial(`city-marker-material-${city.code}`, sceneInstance);
			markerMaterial.diffuseColor = new Color3(0.31, 0.85, 0.8);
			markerMaterial.emissiveColor = new Color3(0.12, 0.55, 0.52);
			marker.material = markerMaterial;

			const label = createLabelPlane(
				babylonApi,
				sceneInstance,
				city.name,
				0.1,
				position,
			);

			cityArtifacts.push({ marker, label });
		}
		renderedDatasetKey = currentDataset.datasetKey;
		renderedCityCount = currentDataset.cities.length;
		status = `Rendering ${currentDataset.cities.length} prepared cities in Babylon using ${activeProjection ?? 'Globe 3D'}.`;
	}

	async function buildOrRefreshConeLayer(): Promise<void> {
		if (!babylon || !scene) {
			disposeConeLayer();
			return;
		}
		if (!$coneSettings.visible) {
			disposeConeLayer();
			return;
		}
		if (!sceneReady) {
			return;
		}
		if (!coneController) {
			coneController = createConeMeshController(scene);
			setupConeClickHandler(scene);
		}
		if (!dataset || activeYear === null) {
			coneController.update([]);
			return;
		}

		const cityCount = dataset.cities.length;
		if (cityCount === 0) return;

		try {
			const descriptors = await computeCones({
				preparedDataset: dataset,
				year: activeYear,
				angularPrecisionDeg: $coneSettings.angularPrecision,
				neighborLimit: $coneSettings.neighborLimit,
				restrictionMode: $coneSettings.restrictionMode,
				shape: 'road',
				coneLengthMeters: $coneSettings.coneLengthKm * 1000,
				projectionStart,
				projectionEnd,
				projectionPercent,
				projectionStartSettings,
				projectionEndSettings,
			}, coneGpuEngine);
			coneController.update(descriptors);
			coneReplayCount += 1;
			coneDescriptorCount = descriptors.length;
			status = `Rendering ${descriptors.length} cones.`;
		} catch (error) {
			console.error('Cone layer build failed', error);
			status = `Cone layer failed: ${error instanceof Error ? error.message : String(error)}`;
		}
	}

	async function syncViewport(currentDataset: PreparedDataset | null): Promise<void> {
		if (!babylon || !sceneReady || !scene) {
			return;
		}

		if (!currentDataset) {
			renderedDatasetKey = null;
			disposeCountryLayer();
			disposeCityArtifacts();
			disposeConeLayer();
			status = 'Load a reduced dataset to display the Babylon city viewport.';
			return;
		}

		const forceRebuild = currentDataset.datasetKey !== renderedDatasetKey || !countryLayerReady;
		if (forceRebuild) {
			disposeCountryLayer();
			disposeConeLayer();
		}
		await buildOrRefreshCountryLayer(forceRebuild);

		if (currentDataset.datasetKey !== renderedDatasetKey || cityArtifacts.length !== currentDataset.cities.length) {
			createCityArtifacts(babylon, scene, currentDataset);
		} else {
			updateCityArtifactPositions(currentDataset);
		}

		await buildOrRefreshConeLayer();
	}

	$: if (babylon && sceneReady && scene) {
		replayNonce;
		void syncViewport(dataset);
	}

	$: if (countryLayerReady && countryMaterial) {
		countryMaterialOpacity;
		applyCountryMaterialOpacity();
	}

	$: if (countryLayerReady && babylon && scene) {
		projectionStart;
		projectionEnd;
		projectionPercent;
		projectionStartSettings;
		projectionEndSettings;
		countryExtrusionPercent;
		void buildOrRefreshCountryLayer(false);
	}

	$: if (activeProfile && activeProfile !== currentProfile && engine && babylon && currentProfile !== null) {
		void switchProfile(activeProfile);
	}

	$: if (babylon && sceneReady && scene) {
		$coneSettings;
		void buildOrRefreshConeLayer();
	}

	onMount(() => {
		const cleanup = (): void => {
			sceneReady = false;
			resizeObserver?.disconnect();
			resizeObserver = null;
			disposeCountryLayer();
			disposeCityArtifacts();
			disposeConeLayer();
			engine?.stopRenderLoop();
			scene?.dispose();
			engineRegistry.dispose();
			engineHandle = null;
			scene = null;
			engine = null;
			babylon = null;
			webgl2Context = null;
			activeKernel = null;
			renderedDatasetKey = null;
		};

		void (async () => {
			if (!canvas || !host) {
				status = 'Babylon viewport unavailable.';
				return;
			}

			try {
				const support = detectWebGlSupport();
				webgl2Available = support.webgl2;
				webgl1Available = support.webgl1;
				if (!support.webgl2 && !support.webgl1) {
					status = 'Babylon viewport initialization failed: no WebGL context could be created in this browser.';
					return;
				}

				const [
					sceneModule,
					cameraModule,
					lightModule,
					meshBuilderModule,
					meshModule,
					vertexDataModule,
					abstractMeshModule,
					materialModule,
					textureModule,
					staticTextureModule,
					colorModule,
					vectorModule,
				] = await Promise.all([
					import('@babylonjs/core/scene'),
					import('@babylonjs/core/Cameras/arcRotateCamera'),
					import('@babylonjs/core/Lights/hemisphericLight'),
					import('@babylonjs/core/Meshes/meshBuilder'),
					import('@babylonjs/core/Meshes/mesh'),
					import('@babylonjs/core/Meshes/mesh.vertexData'),
					import('@babylonjs/core/Meshes/abstractMesh'),
					import('@babylonjs/core/Materials/standardMaterial'),
					import('@babylonjs/core/Materials/Textures/dynamicTexture'),
					import('@babylonjs/core/Materials/Textures/texture'),
					import('@babylonjs/core/Maths/math.color'),
					import('@babylonjs/core/Maths/math.vector'),
				]);

				if (cancelled) {
					return;
				}

				babylon = {
					Scene: sceneModule.Scene,
					ArcRotateCamera: cameraModule.ArcRotateCamera,
					HemisphericLight: lightModule.HemisphericLight,
					MeshBuilder: meshBuilderModule.MeshBuilder,
					Mesh: meshModule.Mesh,
					VertexData: vertexDataModule.VertexData,
					AbstractMesh: abstractMeshModule.AbstractMesh,
					StandardMaterial: materialModule.StandardMaterial,
					DynamicTexture: textureModule.DynamicTexture,
					Texture: staticTextureModule.Texture,
					Color3: colorModule.Color3,
					Color4: colorModule.Color4,
					Vector3: vectorModule.Vector3,
				};

				const initialProfile = resolveFinalCountryProfile();
				if (initialProfile === 'webgpu') {
					const handle = await engineRegistry.obtain('webgpu', canvas);
					engineHandle = handle;
					engine = handle.engine;
					activeKernel = new WebGpuComputeBackend(engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine);
					coneGpuEngine = new WebGpuConeGpuEngine(engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine);
					webgl2Context = null;
					webgl2Available = false;
					webgl1Available = false;
				} else {
					const contextOptions = {
						antialias: true,
						alpha: true,
						stencil: true,
						preserveDrawingBuffer: true,
					};
					webgl2Context = canvas.getContext('webgl2', contextOptions) as WebGL2RenderingContext | null;
					const webgl1Context = webgl2Context
						? null
						: (canvas.getContext('webgl', contextOptions) ??
								canvas.getContext('experimental-webgl', contextOptions)) as WebGLRenderingContext | null;
					const context = webgl2Context ?? webgl1Context;
					if (!context) {
						status = 'Babylon viewport initialization failed: the Babylon canvas could not create a WebGL context.';
						return;
					}
					webgl2Available = Boolean(webgl2Context);
					webgl1Available = !webgl2Available && Boolean(webgl1Context);

					const handle = await engineRegistry.obtain('webgl2', canvas);
					engineHandle = handle;
					engine = handle.engine;
					if (webgl2Context) {
						activeKernel = new WebGl2ComputeBackend(engine, webgl2Context);
						coneGpuEngine = new WebGl2ConeGpuEngine(engine, webgl2Context);
					}
				}

				scene = new babylon.Scene(engine);
				scene.clearColor = new babylon.Color4(0.02, 0.05, 0.07, 1);

				const camera = new babylon.ArcRotateCamera(
					'app-babylon-camera',
					Math.PI / 2.2,
					Math.PI / 2.7,
					3.3,
					babylon.Vector3.Zero(),
					scene,
				);
				camera.attachControl(canvas, true);
				camera.beta = Math.PI / 3.1;
				camera.lowerBetaLimit = 0.25;
				camera.upperBetaLimit = Math.PI - 0.25;
				camera.lowerRadiusLimit = 1.8;
				camera.upperRadiusLimit = 8;
				camera.wheelPrecision = 55;
				camera.panningSensibility = 0;

				const light = new babylon.HemisphericLight('app-babylon-light', new babylon.Vector3(0, 1, 0), scene);
				light.intensity = 0.95;

				currentProfile = activeProfile;
				sceneReady = true;
				coneController = createConeMeshController(scene);
				setupConeClickHandler(scene);
				status = initialProfile === 'webgpu'
					? 'Babylon scene ready on WebGPU.'
					: support.webgl2
						? 'Babylon scene ready on WebGL2.'
						: 'Babylon scene ready on WebGL1.';
				if (!dataset) {
					syncViewport(dataset);
				}

				resizeObserver = new ResizeObserver(() => {
					engine?.resize();
				});
				resizeObserver.observe(host);

				engine.runRenderLoop(() => {
					scene?.render();
				});

				warmSecondaryProfile(initialProfile);
			} catch (error) {
				status = `Babylon viewport initialization failed: ${
					error instanceof Error ? error.message : String(error)
				}`;
				console.error('Babylon viewport initialization failed', error);
				cleanup();
			}
		})();

		return () => {
			cancelled = true;
			cleanup();
		};
	});
</script>

<section
	class="viewport"
	bind:this={host}
	aria-label="Babylon city viewport"
	data-testid="babylon-viewport"
	data-country-replay-count={countryReplayCount}
	data-country-buffer-signature={lastCountryBufferSignature ?? ''}
	data-cone-replay-count={coneReplayCount}
	data-cone-descriptor-count={coneDescriptorCount}
>
	<header class="viewport-header">
		<div>
			<p class="eyebrow">Babylon viewport</p>
			<h2>Cities rendered on the globe</h2>
		</div>
		<div class="diagnostics">
			<p class="status">{status}</p>
			<ul>
				<li>WebGL2: {webgl2Available ? 'yes' : 'no'}</li>
				<li>WebGL1 fallback: {webgl1Available ? 'yes' : 'no'}</li>
				<li>Scene ready: {sceneReady ? 'yes' : 'no'}</li>
				<li>Countries layer: {countryLayerReady ? 'yes' : 'no'}</li>
				<li>Dataset: {dataset?.datasetKey ?? 'none'}</li>
				<li>Cities injected: {renderedCityCount}</li>
				<li>Year: {activeYear ?? 'none'}</li>
				<li>Projection: {activeProjection ?? 'none'}</li>
				<li>Profile: {activeProfile ?? 'none'}</li>
				<li>Cones layer: {$coneSettings.visible ? 'yes' : 'no'}</li>
				<li>Cones rendered: {coneDescriptorCount}</li>
			</ul>
		</div>
	</header>

	<div class="canvas-shell">
		{#key activeProfile}
			<canvas bind:this={canvas} aria-label="Babylon 3D canvas" data-testid="babylon-canvas"></canvas>
		{/key}
		{#if !dataset}
			<div class="empty-state">
				<p>No dataset loaded yet.</p>
				<span>Load the reduced dataset to display the city meshes and labels.</span>
			</div>
		{/if}
	</div>
</section>

<style>
	.viewport {
		position: fixed;
		inset: 0;
		z-index: 0;
		overflow: hidden;
		background:
			linear-gradient(180deg, rgba(6, 14, 18, 0.82), rgba(6, 10, 14, 0.96)),
			radial-gradient(circle at top right, rgba(73, 163, 160, 0.16), transparent 34%);
	}

	.viewport-header {
		position: absolute;
		inset: 1rem 1rem auto 1rem;
		z-index: 2;
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		pointer-events: none;
	}

	.eyebrow {
		margin: 0;
		font-size: 0.72rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #88d6d2;
	}

	h2 {
		margin: 0.15rem 0 0;
		font-size: 1.08rem;
	}

	.status {
		margin: 0;
		max-width: 26rem;
		font-size: 0.92rem;
		color: #b9ced1;
		text-align: right;
	}

	.diagnostics {
		display: grid;
		gap: 0.45rem;
		justify-items: end;
		pointer-events: auto;
	}

	.diagnostics ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.45rem 0.75rem;
		font-size: 0.75rem;
		color: #91aeb3;
	}

	.canvas-shell {
		position: absolute;
		inset: 0;
		overflow: hidden;
		background:
			radial-gradient(circle at center, rgba(32, 72, 82, 0.36), rgba(2, 5, 8, 0.96) 66%);
	}

	canvas {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
		outline: none;
		touch-action: none;
	}

	.empty-state {
		position: absolute;
		inset: 0;
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 0.35rem;
		padding: 1.5rem;
		text-align: center;
		color: #cfe2e2;
		background: linear-gradient(180deg, rgba(6, 14, 18, 0.28), rgba(6, 14, 18, 0.52));
		pointer-events: none;
	}

	.empty-state p {
		margin: 0;
		font-weight: 700;
	}

	.empty-state span {
		max-width: 28rem;
	}
</style>
