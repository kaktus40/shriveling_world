/** Raw city record as received from the dataset source. */
export interface SourceCityRecord {
	readonly code: string;
	readonly name: string;
	readonly latitudeDegrees: number;
	readonly longitudeDegrees: number;
	readonly yearlyRoadAlphaDegrees?: Readonly<Record<number, number>>;
}

/** Raw city-to-city edge as received from the dataset source. */
export interface SourceEdgeRecord {
	readonly originCode: string;
	readonly destinationCode: string;
}

/** Raw file extracted from a bundled dataset archive. */
export interface SourceFile {
	readonly name: string;
	readonly text: string;
}

export type ScientificDatasetFileKind =
	| 'cities'
	| 'transportModeSpeeds'
	| 'transportModes'
	| 'transportNetwork'
	| 'populations';

export interface ScientificDatasetFileMatch {
	readonly kind: ScientificDatasetFileKind;
	readonly file: SourceFile;
	readonly headers: readonly string[];
}

export interface ScientificDatasetExtraCityFile {
	readonly file: SourceFile;
	readonly headers: readonly string[];
}

export interface ScientificDatasetGeoJsonFile {
	readonly file: SourceFile;
}

export interface ScientificDatasetFileDiagnostic {
	readonly level: 'warning' | 'error';
	readonly message: string;
	readonly source?: string;
}

export interface ScientificDatasetFileManifest {
	readonly required: Readonly<Partial<Record<ScientificDatasetFileKind, ScientificDatasetFileMatch>>>;
	readonly geojson: ScientificDatasetGeoJsonFile | null;
	readonly extraCityFiles: readonly ScientificDatasetExtraCityFile[];
	readonly diagnostics: readonly ScientificDatasetFileDiagnostic[];
	readonly valid: boolean;
}

/** Raw dataset before ingestion validation. */
export interface SourceDataset {
	readonly datasetKey: string;
	readonly cities: readonly SourceCityRecord[];
	readonly edges: readonly SourceEdgeRecord[];
}

/** Ingested dataset after structural validation. */
export interface IngestedDataset {
	readonly datasetKey: string;
	readonly cities: readonly SourceCityRecord[];
	readonly edges: readonly SourceEdgeRecord[];
}

/** Prepared city with stable index and normalized coordinates. */
export interface PreparedCity {
	readonly cityIndex: number;
	readonly code: string;
	readonly name: string;
	readonly latitudeRadians: number;
	readonly longitudeRadians: number;
}

/** Prepared edge with stable city indexes. */
export interface PreparedEdge {
	readonly originCityIndex: number;
	readonly destinationCityIndex: number;
}

/** Prepared dataset used by static and dynamic precompute stages. */
export interface PreparedDataset {
	readonly datasetKey: string;
	readonly cities: readonly PreparedCity[];
	readonly edges: readonly PreparedEdge[];
	readonly cityIndexByCode: ReadonlyMap<string, number>;
	readonly cityLonLatRadians: Float32Array;
	readonly yearlyRoadAlphaRadians: ReadonlyMap<number, Float32Array>;
	readonly yearValues: readonly number[];
}
