/**
 * Orchestrator-managed named resource registry and atomic output publication.
 * Resources are declared by generator manifests and may reside in CPU/GPU/shared
 * memory. Publication swaps a small map of output handles in one step; payload
 * buffers are never cloned into a global memory snapshot.
 */
import type { GeneratorManifest, ResourceRef } from "../../contracts/manifest";
import type {
  ResourceLocation,
  ResourceScope,
} from "../../contracts/resources";
import { OrchestratorError } from "./errors";

/** Resolved binding used by a generator at initialization time. */
export interface ResourceBinding {
  readonly name: string;
  readonly access: "read" | "write" | "readwrite";
  readonly format: string;
  readonly location: ResourceLocation;
}

function sameDeclaration(a: ResourceRef, b: ResourceRef): boolean {
  return (
    a.type === b.type &&
    a.scope === b.scope &&
    a.lifetime === b.lifetime &&
    a.location === b.location &&
    a.optional === b.optional &&
    a.publish === b.publish
  );
}

/** Registry of declared resources and the currently published output handles. */
export class ResourceRegistry {
  private readonly declared = new Map<string, ResourceRef>();
  private publishedMap: ReadonlyMap<string, unknown> = new Map<
    string,
    unknown
  >();
  private _publicationId = 0;

  /** Declares a named resource; rejects conflicting redeclarations. */
  register(ref: ResourceRef): void {
    const existing = this.declared.get(ref.name);
    if (existing) {
      if (!sameDeclaration(existing, ref)) {
        throw new OrchestratorError(
          "MANIFEST_INVALID",
          `Conflicting resource declaration: ${ref.name}`,
          {
            details: { resource: ref.name, existing, incoming: ref },
            fatal: true,
          },
        );
      }
      return;
    }
    this.declared.set(ref.name, { ...ref });
  }

  /** Returns the read-only declaration of a resource, or `undefined` if unknown. */
  resolve(name: string): ResourceRef | undefined {
    return this.declared.get(name);
  }

  /** Resolves manifest binding names against declared resources. */
  bindingsFor(manifest: GeneratorManifest): readonly ResourceBinding[] {
    return manifest.bindings.map((binding) => {
      const resource = this.declared.get(binding.name);
      if (!resource) {
        throw new OrchestratorError(
          "MANIFEST_INVALID",
          `Undeclared binding resource ${binding.name} in generator ${manifest.id}`,
          {
            details: { generator: manifest.id, resource: binding.name },
            fatal: true,
          },
        );
      }
      if (resource.location !== binding.location) {
        throw new OrchestratorError(
          "MANIFEST_INVALID",
          `Binding location mismatch for ${binding.name} in generator ${manifest.id}`,
          {
            details: {
              generator: manifest.id,
              resource: binding.name,
              declared: resource.location,
              bound: binding.location,
            },
            fatal: true,
          },
        );
      }
      return {
        name: binding.name,
        access: binding.access,
        format: binding.format,
        location: binding.location,
      };
    });
  }

  /**
   * Atomically publishes the provided output handles.
   * Only declared, publishable outputs are accepted. The published map
   * reference is swapped once after all outputs pass validation.
   */
  publish(outputs: Readonly<Record<string, unknown>>): void {
    for (const name of Object.keys(outputs)) {
      const ref = this.declared.get(name);
      if (!ref) {
        throw new OrchestratorError(
          "MANIFEST_INVALID",
          `Undeclared published resource: ${name}`,
          {
            details: { resource: name },
            fatal: true,
          },
        );
      }
      if (!ref.publish) {
        throw new OrchestratorError(
          "MANIFEST_INVALID",
          `Resource is not publishable: ${name}`,
          {
            details: { resource: name },
            fatal: true,
          },
        );
      }
    }

    const next = new Map<string, unknown>(this.publishedMap);
    for (const [name, handle] of Object.entries(outputs))
      next.set(name, handle);
    this.publishedMap = next;
    this._publicationId += 1;
  }

  /** Currently published output handles (read-only map view; no payload copy). */
  get published(): ReadonlyMap<string, unknown> {
    return this.publishedMap;
  }

  /** Monotonic publication counter; never reset (distinct from datasetVersion). */
  get publicationId(): number {
    return this._publicationId;
  }

  /** Releases declared and published resources belonging to one scope. */
  release(scope: ResourceScope): void {
    const next = new Map<string, unknown>(this.publishedMap);
    for (const [name, ref] of this.declared) {
      if (ref.scope === scope) {
        this.declared.delete(name);
        next.delete(name);
      }
    }
    this.publishedMap = next;
  }

  /** Clears all declared and published resources (used on dispose). */
  clear(): void {
    this.declared.clear();
    this.publishedMap = new Map<string, unknown>();
  }
}
