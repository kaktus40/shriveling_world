/**
 * Shared resource and identity contracts.
 * Defines stable IDs and opaque published handles; mutable internal buffers are
 * never exposed through public contracts.
 */

export type ResourceScope = "dataset" | "topology" | "on-demand" | "ephemeral";
export type ResourceLifetime = "persistent" | "annual" | "transient";
export type ResourceLocation = "cpu" | "gpu" | "shared";

/** Stable dense city identifier (never a raw CSV line number). */
export type CityId = number & { readonly __brand: "CityId" };
/** Stable unique city code from the dataset. */
export type CityCode = number & { readonly __brand: "CityCode" };
/** Stable dense transport edge identifier. */
export type EdgeId = number & { readonly __brand: "EdgeId" };

/** Opaque published resource handle; consumers cannot mutate the referenced resource. */
export type PublishedHandle<TKind extends string> = string & {
  readonly __kind: TKind;
};

export type PublishedGeometryHandle = PublishedHandle<"geometry">;
export type PublishedIndexHandle = PublishedHandle<"index">;
