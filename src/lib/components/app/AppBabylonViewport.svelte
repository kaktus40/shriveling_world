	<script lang="ts">
	import { onMount } from 'svelte';
	import type { PreparedDataset } from '$lib/domain/data';
	type BabylonEngine = import('@babylonjs/core/Engines/engine').Engine;
	type BabylonScene = import('@babylonjs/core/scene').Scene;
	type BabylonMesh = import('@babylonjs/core/Meshes/mesh').Mesh;

	export let dataset: PreparedDataset | null = null;
	export let activeYear: number | null = null;
	export let activeProjection: string | null = null;
	export let activeProfile: string | null = null;

	type BabylonModule = {
		Engine: typeof import('@babylonjs/core/Engines/engine').Engine;
		Scene: typeof import('@babylonjs/core/scene').Scene;
		ArcRotateCamera: typeof import('@babylonjs/core/Cameras/arcRotateCamera').ArcRotateCamera;
		HemisphericLight: typeof import('@babylonjs/core/Lights/hemisphericLight').HemisphericLight;
		MeshBuilder: typeof import('@babylonjs/core/Meshes/meshBuilder').MeshBuilder;
		Mesh: typeof import('@babylonjs/core/Meshes/mesh').Mesh;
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

	let host: HTMLElement | null = null;
	let canvas: HTMLCanvasElement | null = null;
	let engine: BabylonEngine | null = null;
	let scene: BabylonScene | null = null;
	let babylon: BabylonModule | null = null;
	let sceneReady = false;
	let status = 'Babylon viewport warming up...';
	let webgl2Available = false;
	let webgl1Available = false;
	let countryLayerReady = false;
	let renderedDatasetKey: string | null = null;
	let renderedCityCount = 0;
	let cityArtifacts: CityArtifact[] = [];
	let countryArtifacts: BabylonMesh[] = [];
	let resizeObserver: ResizeObserver | null = null;

	const globeRadius = 1.25;

	function toWorldPosition(latitudeRadians: number, longitudeRadians: number, radius: number): { x: number; y: number; z: number } {
		const cosLatitude = Math.cos(latitudeRadians);
		return {
			x: radius * cosLatitude * Math.cos(longitudeRadians),
			y: radius * Math.sin(latitudeRadians),
			z: radius * cosLatitude * Math.sin(longitudeRadians),
		};
	}

	function disposeCityArtifacts(): void {
		for (const artifact of cityArtifacts) {
			artifact.label.dispose(true, true);
			artifact.marker.dispose(true, true);
		}
		cityArtifacts = [];
		renderedCityCount = 0;
	}

	function disposeCountryArtifacts(): void {
		for (const artifact of countryArtifacts) {
			artifact.dispose(true, true);
		}
		countryArtifacts = [];
		countryLayerReady = false;
	}

	function applyGeographicSphereUvs(countryShell: BabylonMesh): void {
		const positions = countryShell.getVerticesData('position');
		if (!positions) {
			return;
		}

		const uvs: number[] = [];
		for (let index = 0; index < positions.length; index += 3) {
			const x = positions[index] ?? 0;
			const y = positions[index + 1] ?? 0;
			const z = positions[index + 2] ?? 0;
			const radius = Math.hypot(x, y, z) || globeRadius;
			const longitude = Math.atan2(z, x);
			const latitude = Math.asin(Math.max(-1, Math.min(1, y / radius)));
			const u = (longitude + Math.PI) / (2 * Math.PI);
			const v = (latitude + Math.PI / 2) / Math.PI;
			uvs.push(u, v);
		}

		countryShell.setVerticesData('uv', new Float32Array(uvs), true);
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

	function createCountryLayer(
		babylonApi: BabylonModule,
		sceneInstance: BabylonScene,
		currentDataset: PreparedDataset,
	): void {
		if (countryLayerReady) {
			return;
		}

		const { MeshBuilder, StandardMaterial, Texture, Color3 } = babylonApi;
		const countryShell = MeshBuilder.CreateSphere(
			'app-babylon-country-layer',
			{ diameter: globeRadius * 2.01, segments: 96 },
			sceneInstance,
		);
		countryShell.isPickable = false;

		const material = new StandardMaterial('app-babylon-country-layer-material', sceneInstance);
		material.backFaceCulling = true;
		material.diffuseColor = new Color3(1, 1, 1);
		material.emissiveColor = new Color3(0.08, 0.09, 0.11);
		material.specularColor = new Color3(0.12, 0.12, 0.12);
		material.alpha = 0.95;
		const countryTexture = new Texture('/assets/earthmap4k.jpg', sceneInstance);
		countryTexture.hasAlpha = false;
		material.diffuseTexture = countryTexture;
		countryShell.material = material;
		applyGeographicSphereUvs(countryShell);

		countryArtifacts = [countryShell];
		countryLayerReady = true;
		status = `Rendering countries with world map texture for ${currentDataset.datasetKey}.`;
	}

	function createCityArtifacts(babylonApi: BabylonModule, sceneInstance: BabylonScene, currentDataset: PreparedDataset): void {
		const { MeshBuilder, StandardMaterial, Color3, Vector3 } = babylonApi;

		disposeCityArtifacts();

		for (const city of currentDataset.cities) {
			const position = toWorldPosition(city.latitudeRadians, city.longitudeRadians, globeRadius + 0.04);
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
		status = `Rendering ${currentDataset.cities.length} prepared cities in Babylon.`;
	}

	function syncViewport(currentDataset: PreparedDataset | null): void {
		if (!babylon || !sceneReady || !scene) {
			return;
		}

		if (!currentDataset) {
			renderedDatasetKey = null;
			disposeCountryArtifacts();
			disposeCityArtifacts();
			status = 'Load a reduced dataset to display the Babylon city viewport.';
			return;
		}

		createCountryLayer(babylon, scene, currentDataset);

		if (currentDataset.datasetKey !== renderedDatasetKey) {
			createCityArtifacts(babylon, scene, currentDataset);
		}
	}

	$: if (babylon && sceneReady && scene) {
		syncViewport(dataset);
	}

	onMount(() => {
		let cancelled = false;

		const cleanup = (): void => {
			sceneReady = false;
			resizeObserver?.disconnect();
			resizeObserver = null;
			disposeCountryArtifacts();
			disposeCityArtifacts();
			engine?.stopRenderLoop();
			scene?.dispose();
			engine?.dispose();
			scene = null;
			engine = null;
			babylon = null;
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
					engineModule,
					sceneModule,
					cameraModule,
					lightModule,
					meshBuilderModule,
					meshModule,
					abstractMeshModule,
					materialModule,
					textureModule,
					staticTextureModule,
					colorModule,
					vectorModule,
				] = await Promise.all([
					import('@babylonjs/core/Engines/engine'),
					import('@babylonjs/core/scene'),
					import('@babylonjs/core/Cameras/arcRotateCamera'),
					import('@babylonjs/core/Lights/hemisphericLight'),
					import('@babylonjs/core/Meshes/meshBuilder'),
					import('@babylonjs/core/Meshes/mesh'),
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
					Engine: engineModule.Engine,
					Scene: sceneModule.Scene,
					ArcRotateCamera: cameraModule.ArcRotateCamera,
					HemisphericLight: lightModule.HemisphericLight,
					MeshBuilder: meshBuilderModule.MeshBuilder,
					Mesh: meshModule.Mesh,
					AbstractMesh: abstractMeshModule.AbstractMesh,
					StandardMaterial: materialModule.StandardMaterial,
					DynamicTexture: textureModule.DynamicTexture,
					Texture: staticTextureModule.Texture,
					Color3: colorModule.Color3,
					Color4: colorModule.Color4,
					Vector3: vectorModule.Vector3,
				};

				const contextOptions = {
					antialias: true,
					alpha: true,
					stencil: true,
					preserveDrawingBuffer: true,
				};
				const webgl2Context = canvas.getContext('webgl2', contextOptions) as WebGL2RenderingContext | null;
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

				engine = new babylon.Engine(context, true, {
					preserveDrawingBuffer: true,
					stencil: true,
					antialias: true,
					powerPreference: 'high-performance',
				});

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

				const globe = babylon.MeshBuilder.CreateSphere(
					'app-babylon-globe',
					{ diameter: globeRadius * 2, segments: 64 },
					scene,
				);
				globe.isPickable = false;

				const globeMaterial = new babylon.StandardMaterial('app-babylon-globe-material', scene);
				globeMaterial.diffuseColor = new babylon.Color3(0.08, 0.16, 0.2);
				globeMaterial.emissiveColor = new babylon.Color3(0.03, 0.05, 0.08);
				globeMaterial.specularColor = new babylon.Color3(0.2, 0.3, 0.32);
				globe.material = globeMaterial;

				sceneReady = true;
				status = support.webgl2 ? 'Babylon scene ready on WebGL2.' : 'Babylon scene ready on WebGL1.';
				syncViewport(dataset);

				resizeObserver = new ResizeObserver(() => {
					engine?.resize();
				});
				resizeObserver.observe(host);

				engine.runRenderLoop(() => {
					scene?.render();
				});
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

<section class="viewport" bind:this={host} aria-label="Babylon city viewport" data-testid="babylon-viewport">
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
			</ul>
		</div>
	</header>

	<div class="canvas-shell">
		<canvas bind:this={canvas} aria-label="Babylon 3D canvas" data-testid="babylon-canvas"></canvas>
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
		width: min(100%, 72rem);
		display: grid;
		gap: 0.85rem;
		padding: 1.1rem;
		border-radius: 1.35rem;
		background:
			linear-gradient(180deg, rgba(6, 14, 18, 0.96), rgba(6, 10, 14, 0.92)),
			radial-gradient(circle at top right, rgba(73, 163, 160, 0.16), transparent 30%);
		border: 1px solid rgba(138, 168, 178, 0.18);
		box-shadow: 0 1.4rem 2.6rem rgba(0, 0, 0, 0.3);
	}

	.viewport-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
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
		position: relative;
		min-height: 31rem;
		border-radius: 1rem;
		overflow: hidden;
		background:
			radial-gradient(circle at center, rgba(32, 72, 82, 0.62), rgba(2, 5, 8, 0.96) 66%);
		border: 1px solid rgba(138, 168, 178, 0.14);
	}

	canvas {
		display: block;
		width: 100%;
		height: 31rem;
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
