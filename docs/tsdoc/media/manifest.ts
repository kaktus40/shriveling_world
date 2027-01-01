/**
 * @module src/contracts/manifest
 * Valibot schemas and TypeScript types for folder-based generator `manifest.json` files.
 * Contains pure schema definitions with no runtime discovery or execution logic.
 */

import * as v from "valibot";
import {
  DATA_SCOPES,
  GENERATOR_KINDS,
  RESOURCE_LIFETIMES,
  RESOURCE_LOCATIONS,
} from "./constants.js";

/** Kebab-case generator identifier schema. */
export const generatorIdSchema = v.pipe(
  v.string(),
  v.regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, "Generator id must be kebab-case"),
);

/** Non-empty string helper schema. */
const nonEmptyString = v.pipe(v.string(), v.minLength(1));

/** Resource reference schema for generator inputs and outputs. */
export const resourceRefSchema = v.object({
  name: nonEmptyString,
  type: nonEmptyString,
  scope: v.picklist(DATA_SCOPES),
  lifetime: v.picklist(RESOURCE_LIFETIMES),
  location: v.picklist(RESOURCE_LOCATIONS),
  optional: v.boolean(),
  publish: v.boolean(),
});

/** Logical resource binding schema shared between TypeScript and shaders. */
export const bindingSchema = v.object({
  name: nonEmptyString,
  access: v.picklist(["read", "write", "readwrite"]),
  format: nonEmptyString,
  location: v.picklist(RESOURCE_LOCATIONS),
  bindingIndex: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
});

/** Buffer allocation and sizing policy schema. */
export const sizePolicySchema = v.object({
  mode: v.picklist(["fixedMax", "dynamic", "derived"]),
  owner: nonEmptyString,
  maxElementsFormula: v.optional(nonEmptyString),
});

/** Numerical precision, units, and determinism schema. */
export const numericPolicySchema = v.object({
  units: nonEmptyString,
  precision: v.picklist(["f32", "f64", "i32", "u32", "mixed"]),
  tolerance: v.optional(v.pipe(v.number(), v.minValue(0))),
  tieBreak: v.optional(nonEmptyString),
});

/** Output validation rule schema. */
export const validationRuleSchema = v.object({
  kind: v.picklist(["finite", "range", "shape", "indexBounds", "custom"]),
  target: nonEmptyString,
  description: v.optional(nonEmptyString),
});

/** Optional test/debug hooks schema. */
export const debugConfigSchema = v.object({
  readbackSupported: v.boolean(),
  timingLabel: v.optional(nonEmptyString),
});

/** Radio-style variant group schema when multiple generators produce the same resource. */
export const variantGroupSchema = v.object({
  group: generatorIdSchema,
  discriminant: nonEmptyString,
  label: nonEmptyString,
  default: v.optional(v.boolean()),
});

/** Complete Valibot schema for `src/compute/generators/<id>/manifest.json`. */
export const generatorManifestSchema = v.object({
  id: generatorIdSchema,
  version: nonEmptyString,
  kind: v.picklist(GENERATOR_KINDS),
  ownerModule: nonEmptyString,
  inputs: v.array(resourceRefSchema),
  outputs: v.pipe(v.array(resourceRefSchema), v.minLength(1)),
  dependencies: v.array(nonEmptyString),
  bindings: v.array(bindingSchema),
  scopes: v.pipe(v.array(v.picklist(DATA_SCOPES)), v.minLength(1)),
  sizePolicy: sizePolicySchema,
  numeric: numericPolicySchema,
  triggers: v.array(nonEmptyString),
  validation: v.array(validationRuleSchema),
  variantGroup: v.optional(variantGroupSchema),
  documentation: v.optional(nonEmptyString),
  debug: v.optional(debugConfigSchema),
});

/** Inferred TypeScript type for a radio-style variant group declaration. */
export type VariantGroupConfig = v.InferOutput<typeof variantGroupSchema>;

/** Inferred TypeScript type for a resource reference. */
export type ResourceRef = v.InferOutput<typeof resourceRefSchema>;

/** Inferred TypeScript type for a generator binding. */
export type GeneratorBinding = v.InferOutput<typeof bindingSchema>;

/** Inferred TypeScript type for a validated `manifest.json`. */
export type GeneratorManifest = v.InferOutput<typeof generatorManifestSchema>;

/**
 * Validates an unknown JSON payload against `generatorManifestSchema`.
 *
 * @param input - Parsed JSON object from a generator `manifest.json`.
 * @returns Validated `GeneratorManifest`.
 */
export function parseGeneratorManifest(input: unknown): GeneratorManifest {
  return v.parse(generatorManifestSchema, input);
}
