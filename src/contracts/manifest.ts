/**
 * Generator manifest contracts and Valibot schemas.
 * This defines the manifest/resource shape used for DAG validation and
 * profile-independent generator contracts (no runtime execution logic).
 */
import * as v from "valibot";
import type {
  ResourceLifetime,
  ResourceLocation,
  ResourceScope,
} from "./resources";

export const resourceLocationSchema = v.picklist(["cpu", "gpu", "shared"]);
export const resourceScopeSchema = v.picklist([
  "dataset",
  "topology",
  "on-demand",
  "ephemeral",
]);
export const resourceLifetimeSchema = v.picklist([
  "persistent",
  "annual",
  "transient",
]);

export const resourceRefSchema = v.object({
  name: v.pipe(v.string(), v.minLength(1)),
  type: v.pipe(v.string(), v.minLength(1)),
  scope: resourceScopeSchema,
  lifetime: resourceLifetimeSchema,
  location: resourceLocationSchema,
  optional: v.boolean(),
  publish: v.boolean(),
});

export const bindingSchema = v.object({
  name: v.pipe(v.string(), v.minLength(1)),
  access: v.picklist(["read", "write", "readwrite"]),
  format: v.pipe(v.string(), v.minLength(1)),
  location: resourceLocationSchema,
});

export const sizePolicySchema = v.object({
  kind: v.picklist(["fixedMax", "dynamic", "derived"]),
  owner: v.pipe(v.string(), v.minLength(1)),
  maxBounds: v.object({
    maxItems: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
    maxBytes: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  }),
});

export const numericSchema = v.object({
  units: v.pipe(v.string(), v.minLength(1)),
  precision: v.pipe(v.string(), v.minLength(1)),
  toleranceClass: v.pipe(v.string(), v.minLength(1)),
  tieBreak: v.array(v.pipe(v.string(), v.minLength(1))),
});

export const debugSchema = v.object({
  readback: v.optional(v.boolean()),
  timingLabels: v.optional(v.array(v.pipe(v.string(), v.minLength(1)))),
  metrics: v.optional(v.array(v.pipe(v.string(), v.minLength(1)))),
});

export const generatorManifestSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1)),
  version: v.pipe(v.string(), v.minLength(1)),
  kind: v.picklist(["cpu", "gpu", "hybrid"]),
  ownerModule: v.pipe(v.string(), v.minLength(1)),
  inputs: v.array(resourceRefSchema),
  outputs: v.array(resourceRefSchema),
  dependencies: v.array(v.pipe(v.string(), v.minLength(1))),
  bindings: v.array(bindingSchema),
  scopes: v.array(resourceScopeSchema),
  sizePolicy: sizePolicySchema,
  numeric: numericSchema,
  triggers: v.array(v.pipe(v.string(), v.minLength(1))),
  validation: v.array(v.pipe(v.string(), v.minLength(1))),
  debug: v.optional(debugSchema),
});

export type ResourceRef = v.InferOutput<typeof resourceRefSchema>;
export type Binding = v.InferOutput<typeof bindingSchema>;
export type GeneratorManifest = v.InferOutput<typeof generatorManifestSchema>;

export function parseGeneratorManifest(input: unknown): GeneratorManifest {
  return v.parse(generatorManifestSchema, input);
}

export function isGeneratorManifest(
  input: unknown,
): input is GeneratorManifest {
  return v.is(generatorManifestSchema, input);
}

/** Compile-time alignment check between schema enums and resource contract types. */
export type _ResourceContractAlignment = {
  scope: ResourceScope;
  lifetime: ResourceLifetime;
  location: ResourceLocation;
};
