/** Edge alpha atlas — dataset-invariant azimuth data for transport edges. */

/** Number of bits used by the quantized azimuth in an atlas record. */
export const ATLAS_AZIMUTH_BITS = 16;
/** Azimuth equality rule: two azimuths within AZIMUTH_EQUALITY_DEGREES are the same azimuth. */
export const AZIMUTH_EQUALITY_DEGREES = 0.01;
/** Number of quantized azimuth cells (360 / 0.01). */
export const AZIMUTH_CELL_COUNT = 360 / AZIMUTH_EQUALITY_DEGREES;
/** u16 bitmask for the low 16 bits (azimuthBits). */
export const AZIMUTH_BITS_MASK = 0xffff;

/** Byte size of one AtlasEdgeRecord (dest u32 + azimuthBits u32 + yearsPacked u32). */
export const ATLAS_EDGE_RECORD_BYTES = 12;

/** Canonical city order: cities sorted by cityCode lexicographic ascending. */

/** Mode dense index table: sparse transport mode code -> dense index 0..modeCount-1. */
export interface ModeDenseIndexTable {
	/** Index by raw transport mode code. */
	readonly denseIndexByCode: ReadonlyMap<number, number>;
	/** Sparse code for each dense index. */
	readonly codeByDenseIndex: readonly number[];
	/** Number of dense modes. */
	readonly modeCount: number;
	/** Bitmask: bit m is 1 if dense mode m is terrestrial. */
	readonly terrestrialModeBits: number;
}

/** Dataset-invariant transport edge list sorted by (originCityIndex, destinationCityIndex). */
export interface AtlasEdgeRecord {
	readonly dest: number;
	/** Quantized azimuth: clamp(round(azimuthDeg / 0.01), 0, 35999). */
	readonly azimuthBits: number;
	/** Packed years: high 16 bits yearEnd, low 16 bits yearBegin. */
	readonly yearsPacked: number;
}

/** Compact atlas buffers ready for GPU upload. */
export interface EdgeAlphaAtlas {
	/** 3 u32 per edge: (dest, azimuthBits, yearsPacked). */
	readonly records: Uint32Array;
	/** 1 u8 per edge: dense mode index. */
	readonly modeDenseIndexes: Uint8Array;
	/** 1 u32 per edge: pair table index (origin * cityCount + dest). */
	readonly edgePairIndexes: Uint32Array;
	/** Per-origin ranges: (offset, count) pairs, count = 0 when empty. */
	readonly cityRanges: Uint32Array;
	/** Dense mode table for this dataset. */
	readonly modes: ModeDenseIndexTable;
	/** Total number of transport edges in the atlas. */
	readonly totalEdges: number;
}

/** Annual alpha phase output for all years, dataset-invariant. */
export interface EdgeAlphaPhaseOutput {
	/** Per-year prefix offsets into the flat edge list (length yearCount + 1). */
	readonly yearOffsets: Uint32Array;
	/** Per-year per-origin ranges: (offset, count) pairs. */
	readonly cityRanges: Uint32Array;
	/** Per-edge azimuth in radians (f32, from the atlas). */
	readonly edgeAzimuthRadians: Float32Array;
	/** Per-edge alpha in radians (f32). */
	readonly edgeAlphaRadians: Float32Array;
	/** Per-edge destination city index (for consumers needing edge identity). */
	readonly edgeDestinationCityIndexes: Uint32Array;
	/** Per-edge transport mode code (for consumers needing edge identity). */
	readonly edgeTransportModeCodes: Uint32Array;
	/** Road alpha per year (f32). */
	readonly roadAlphaTable: Float32Array;
}

/** Quantizes an azimuth in degrees to 16-bit azimuthBits. */
export function azimuthToBits(azimuthDeg: number): number {
	const bits = Math.round(azimuthDeg / AZIMUTH_EQUALITY_DEGREES);
	return Math.min(AZIMUTH_CELL_COUNT - 1, Math.max(0, bits));
}

/** Packs yearBegin and yearEnd into a u32 (low 16 bits begin, high 16 bits end). */
export function packYears(yearBegin: number, yearEnd: number): number {
	return ((yearEnd & 0xffff) << 16) | (yearBegin & 0xffff);
}

/** Reads yearBegin from a packed years value. */
export function unpackYearBegin(yearsPacked: number): number {
	return yearsPacked & 0xffff;
}

/** Reads yearEnd from a packed years value. */
export function unpackYearEnd(yearsPacked: number): number {
	return (yearsPacked >>> 16) & 0xffff;
}