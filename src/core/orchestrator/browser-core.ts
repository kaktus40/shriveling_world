/**
 * @module src/core/orchestrator/browser-core
 * Browser-safe `ShrivelingCore` factory (`createBrowserShrivelingCore`) using
 * Vite `import.meta.glob` to discover all generator `manifest.json` and `index.ts`
 * modules without Node `fs`/`path`, building the DAG (`variantGroups`),
 * initializing `gpuFramework` + generators in topological order, and returning a
 * `CoreOrchestrator` instance.
 */

import { createGpuFrameworkService } from "../../compute/gpuFramework/index.js";
import {
  type CreateOrchestratorConfig,
  type Generator,
  type GeneratorManifest,
  type Orchestrator,
  parseGeneratorManifest,
  type ShrivelingCore,
} from "../../contracts/index.js";
import { buildAndValidateDag } from "./dag.js";
import { CoreOrchestrator } from "./orchestrator.js";
import {
  createGeneratorContext,
  ResourceRegistry,
} from "./resource-registry.js";

const RAW_MANIFESTS = import.meta.glob<unknown>(
  "../../compute/generators/*/manifest.json",
  { eager: true, import: "default" },
);

const RAW_MODULES = import.meta.glob<{
  readonly manifest: GeneratorManifest;
  readonly createGenerator: () => Generator;
}>("../../compute/generators/*/index.ts", { eager: true });

const RAW_DOCS = import.meta.glob<string>(
  "../../compute/generators/*/README.md",
  { eager: true, query: "?raw", import: "default" },
);

const DOC_BY_GENERATOR_ID = new Map<string, string>();
for (const [path, content] of Object.entries(RAW_DOCS)) {
  const m = /\/compute\/generators\/([^/]+)\/README\.md$/.exec(path);
  if (m) DOC_BY_GENERATOR_ID.set(m[1], content);
}

/**
 * Creates a browser-safe `ShrivelingCore` that discovers all generator
 * manifests via Vite globbing, validates the DAG & `variantGroups`, and
 * initializes `gpuFramework` + generators in topological order.
 */
export function createBrowserShrivelingCore(): ShrivelingCore {
  return {
    async createOrchestrator(
      config: CreateOrchestratorConfig,
    ): Promise<Orchestrator> {
      const mode = config.mode ?? "production";
      const manifests: GeneratorManifest[] = [];
      const modulesById = new Map<
        string,
        { manifest: GeneratorManifest; createGenerator: () => Generator }
      >();

      for (const raw of Object.values(RAW_MANIFESTS)) {
        const parsed = parseGeneratorManifest(raw);
        manifests.push(parsed);
      }

      for (const mod of Object.values(RAW_MODULES)) {
        if (mod?.manifest?.id && typeof mod.createGenerator === "function") {
          modulesById.set(mod.manifest.id, mod);
        }
      }

      // Use "test" DAG mode because dataset source nodes are provided by dataset.worker
      const dag = buildAndValidateDag(manifests, "test");
      const registry = new ResourceRegistry();
      for (const ref of dag.resources) {
        registry.register(ref);
      }

      const gpuFramework = createGpuFrameworkService(config.profile, mode);
      if (config.profile === "webgpu" && "initDevice" in gpuFramework) {
        await (
          gpuFramework as { initDevice: () => Promise<unknown> }
        ).initDevice();
      } else if (config.profile === "webgl2" && "initContext" in gpuFramework) {
        (gpuFramework as { initContext: () => unknown }).initContext();
      }
      const initialized: Generator[] = [];
      const stagingOverlay = new Map<string, unknown>();
      const parameters = new Map<string, unknown>();
      const replayState = { active: false };
      const readbackOutputsSink = new Set<string>();
      for (const id of dag.orderedIds) {
        const mod = modulesById.get(id);
        if (!mod) continue;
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
          }),
        );
        initialized.push(instance);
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
        docByGeneratorId: DOC_BY_GENERATOR_ID,
      });
    },
  };
}
