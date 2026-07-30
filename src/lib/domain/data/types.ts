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

export type ScientificCsvRecord = Readonly<Record<string, unknown>>;

export interface ScientificPopulationRecord extends ScientificCsvRecord {
	readonly cityCode: number;
}

export interface ScientificTransportModeSpeedRecord {
	readonly year: number;
	readonly transportModeCode: number;
	readonly speedKPH: number;
}

export interface ScientificTransportModeRecord {
	readonly code: number;
	readonly name: string;
	readonly terrestrial: boolean;
	readonly speedTab: readonly ScientificTransportModeSpeedRecord[];
}

export interface ScientificTransportNetworkEdge {
	readonly cityCodeOri: number;
	readonly cityCodeDes: number;
	readonly transportModeCode: number;
	readonly eYearBegin?: number;
	readonly eYearEnd?: number;
	readonly origCityInfo?: ScientificCityRecord;
	readonly destCityInfo?: ScientificCityRecord;
}

export interface ScientificCityRecord {
	readonly cityCode: number;
	readonly cityName: string;
	readonly latitude: number;
	readonly longitude: number;
	readonly radius: number;
	readonly populations?: ScientificPopulationRecord;
	readonly extraProperties: Readonly<Record<string, ScientificCsvRecord>>;
	readonly edges: readonly ScientificTransportNetworkEdge[];
}

export interface MergedScientificDataset {
	readonly datasetKey: string;
	readonly cities: readonly ScientificCityRecord[];
	readonly populations: readonly ScientificPopulationRecord[];
	readonly transportModeSpeeds: readonly ScientificTransportModeSpeedRecord[];
	readonly transportModes: readonly ScientificTransportModeRecord[];
	readonly transportNetwork: readonly ScientificTransportNetworkEdge[];
	readonly roadCode: number;
	readonly diagnostics: readonly ScientificDatasetFileDiagnostic[];
}

export interface ScientificYearlySpeeds {
	readonly year: number;
	readonly maxSpeed: number;
	readonly modeSpeeds: ReadonlyMap<number, number>;
	readonly modeAlphas: ReadonlyMap<number, number>;
	readonly terrestrialMinAlpha: number;
	readonly roadAlpha: number;
}

export interface ScientificDatasetTimeline {
	readonly span: {
		readonly begin: number;
		readonly end: number;
	};
	readonly years: readonly number[];
	readonly yearlyData: ReadonlyMap<number, ScientificYearlySpeeds>;
	readonly diagnostics: readonly ScientificDatasetFileDiagnostic[];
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
	readonly yearlyRoadAlphaDegrees?: Readonly<Record<number, number>>;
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
	readonly yearValues: readonly number[];
}

/** Prepared dataset with the scientific annual timeline attached. */
export interface PreparedDatasetWithTimeline extends PreparedDataset {
	readonly scientificTimeline: ScientificDatasetTimeline;
	readonly scientificDataset?: MergedScientificDataset;
}
