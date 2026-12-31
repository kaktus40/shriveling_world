/**
 * @module src/core/orchestrator/index
 * Public entry point for `ShrivelingCore`, orchestrator creation, manifest
 * discovery, DAG validation, and deterministic `init(context)` lifecycle.
 */

import { resolve } from "node:path";
import * as v from "valibot";
import { createGpuFrameworkService } from "../../compute/gpuFramework/index.js";
import {
  type CoreError,
  type CreateOrchestratorConfig,
  createOrchestratorConfigSchema,
  type Generator,
  type Orchestrator,
  type SceneContext,
  type SceneTexturesConfig,
  type ShrivelingCore,
} from "../../contracts/index.js";
import { buildAndValidateDag } from "./dag.js";
import {
  discoverAndLoadGenerators,
  type GeneratorModuleLoader,
} from "./manifest-loader.js";
import { CoreOrchestrator } from "./orchestrator.js";
import {
  createGeneratorContext,
  ResourceRegistry,
} from "./resource-registry.js";

export {
  computeDirtySubgraph,
  executeReplaySubgraph,
  ReplayScheduler,
} from "./replay.js";
export { ResourceRegistry } from "./resource-registry.js";

/** Options for configuring `createShrivelingCore`. */
export interface ShrivelingCoreOptions {
  readonly generatorRoot?: string;
  readonly loadModule?: GeneratorModuleLoader;
  readonly webgpuDevice?: GPUDevice;
  readonly webgl2Context?: WebGL2RenderingContext;
  readonly onScenePrepare?: (
    sceneContext: SceneContext,
    textures?: SceneTexturesConfig,
  ) => Promise<void> | void;
}

/**
 * Creates a `ShrivelingCore` factory capable of spawning isolated `Orchestrator`
 * instances per 3D scene context and compute profile.
 *
 * @param options - Optional root path, module loader, and scene-prepare hook.
 * @returns `ShrivelingCore` instance.
 */
export function createShrivelingCore(
  options: ShrivelingCoreOptions = {},
): ShrivelingCore {
  const generatorRoot =
    options.generatorRoot ?? resolve(process.cwd(), "src/compute/generators");

  return {
    async createOrchestrator(
      config: CreateOrchestratorConfig,
    ): Promise<Orchestrator> {
      v.parse(createOrchestratorConfigSchema, config);
      const mode = config.mode ?? "production";

      const loadedModules = await discoverAndLoadGenerators(
        generatorRoot,
        mode,
        config.generators,
        options.loadModule,
      );

      const dag = buildAndValidateDag(
        loadedModules.map((m) => m.manifest),
        mode,
      );

      const registry = new ResourceRegistry();
      for (const ref of dag.resources) {
        registry.register(ref);
      }

      if (options.onScenePrepare) {
        await options.onScenePrepare(config.sceneContext, config.textures);
      }

      const gpuFramework = createGpuFrameworkService(config.profile, mode, {
        webgpu: options.webgpuDevice
          ? { device: options.webgpuDevice }
          : undefined,
        webgl2: options.webgl2Context
          ? { gl: options.webgl2Context }
          : undefined,
      });
      if (
        config.profile === "webgpu" &&
        !options.webgpuDevice &&
        typeof navigator !== "undefined" &&
        "gpu" in navigator &&
        "initDevice" in gpuFramework &&
        typeof gpuFramework.initDevice === "function"
      ) {
        await (gpuFramework.initDevice as () => Promise<GPUDevice>)();
      } else if (
        config.profile === "webgl2" &&
        !options.webgl2Context &&
        (typeof OffscreenCanvas !== "undefined" ||
          typeof document !== "undefined") &&
        "initContext" in gpuFramework &&
        typeof gpuFramework.initContext === "function"
      ) {
        (gpuFramework.initContext as () => WebGL2RenderingContext)();
      }
      const moduleById = new Map(
        loadedModules.map((m) => [m.manifest.id, m] as const),
      );
      const initialized: Generator[] = [];
      const logger =
        mode === "debug" ? (config.logger ?? console.log) : undefined;
      const stagingOverlay = new Map<string, unknown>();
      const parameters = new Map<string, unknown>();
      const replayState = { active: false };
      const readbackOutputsSink = new Set<string>();

      try {
        for (const id of dag.orderedIds) {
          const mod = moduleById.get(id);
          if (!mod) {
            continue;
          }
          const instance = mod.createGenerator();
          await instance.init(
            createGeneratorContext({
              profile: config.profile,
              mode,
              manifest: mod.manifest,
              gpuFramework,
              registry,
              stagingOverlay,
              parameters,
              replayState,
              readbackOutputsSink,
              logger,
            }),
          );
          initialized.push(instance);
        }
      } catch (error) {
        for (let i = initialized.length - 1; i >= 0; i -= 1) {
          await initialized[i].dispose();
        }
        gpuFramework.dispose();
        const runtimeError: CoreError = {
          code: "RUNTIME_FAILURE",
          message: `Generator init failed: ${(error as Error).message}`,
          fatal: true,
          phase: "init",
        };
        throw runtimeError;
      }

      return new CoreOrchestrator({
        profile: config.profile,
        mode,
        registry,
        gpuFramework,
        generators: initialized,
        dag,
        stagingOverlay,
        parameters,
        replayState,
        readbackOutputsSink,
      });
    },
  };
}
