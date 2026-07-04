import { computeTransportAlpha } from './scientific-precompute-math';
import type {
	MergedScientificDataset,
	ScientificDatasetFileDiagnostic,
	ScientificDatasetTimeline,
	ScientificTransportModeRecord,
	ScientificYearlySpeeds,
} from './types';

interface DataPoint {
	readonly year: number;
	readonly speed: number;
}

/** Standard linear extrapolating interpolator matching the historical toBabylon behavior. */
export function createSpeedInterpolator(basePoints: readonly DataPoint[]): (year: number) => number {
	const length = basePoints.length;
	if (length === 0) {
		return () => 0;
	}
	if (length === 1) {
		return () => basePoints[0].speed;
	}

	const sorted = [...basePoints].sort((left, right) => left.year - right.year);

	return (year: number) => {
		// Constant extrapolation below minimum
		if (year < sorted[0].year) {
			return sorted[0].speed;
		}

		// Linear extrapolation above maximum based on the last segment (last two years)
		if (year > sorted[length - 1].year) {
			const maxPoint = sorted[length - 1];
			const prevPoint = sorted[length - 2];
			const denom = maxPoint.year - prevPoint.year;
			const ratio = denom === 0 ? 0 : (year - prevPoint.year) / denom;
			return prevPoint.speed + ratio * (maxPoint.speed - prevPoint.speed);
		}

		// Binary search to find containing interval
		let low = 0;
		let high = length - 1;
		while (high > low + 1) {
			const mid = Math.floor((low + high) / 2);
			if (sorted[mid].year === year) {
				return sorted[mid].speed;
			} else if (sorted[mid].year < year) {
				low = mid;
			} else {
				high = mid;
			}
		}

		// Linear interpolation between low and high
		const pLow = sorted[low];
		const pHigh = sorted[high];
		const denom = pHigh.year - pLow.year;
		const ratio = denom === 0 ? 0 : (year - pLow.year) / denom;
		return pLow.speed + ratio * (pHigh.speed - pLow.speed);
	};
}

interface EnrichedMode extends ScientificTransportModeRecord {
	readonly yearBegin: number;
	readonly yearEnd: number;
}

export function computeScientificTimeline(merged: MergedScientificDataset): ScientificDatasetTimeline {
	const diagnostics: ScientificDatasetFileDiagnostic[] = [...merged.diagnostics];
	const roadCode = merged.roadCode;

	// 1. Compute operational year limits for each transport mode
	const enrichedModes: EnrichedMode[] = merged.transportModes.map((mode) => {
		const edgesOfMode = merged.transportNetwork.filter((edge) => edge.transportModeCode === mode.code);
		const hasUndefinedBegin = edgesOfMode.some((edge) => edge.eYearBegin === undefined);
		const hasUndefinedEnd = edgesOfMode.some((edge) => edge.eYearEnd === undefined);

		const minEYear = hasUndefinedBegin || edgesOfMode.length === 0
			? null
			: Math.min(...edgesOfMode.map((edge) => edge.eYearBegin as number));
		const maxEYear = hasUndefinedEnd || edgesOfMode.length === 0
			? null
			: Math.max(...edgesOfMode.map((edge) => edge.eYearEnd as number));

		const yearsInSpeedTab = mode.speedTab.map((point) => point.year);
		const minSYear = yearsInSpeedTab.length > 0 ? Math.min(...yearsInSpeedTab) : null;
		const maxSYear = yearsInSpeedTab.length > 0 ? Math.max(...yearsInSpeedTab) : null;

		if (minSYear === null || maxSYear === null) {
			throw new Error(`Transport mode "${mode.name}" (code ${mode.code}) has no speed points.`);
		}

		const yearBegin = Math.max(minSYear, minEYear === null ? -Infinity : minEYear);
		const yearEnd = Math.min(maxSYear, maxEYear === null ? Infinity : maxEYear);

		return {
			...mode,
			yearBegin,
			yearEnd,
		};
	});

	// 2. Compute historical time span
	let begin = Infinity;
	let end = -Infinity;
	let hasNonRoad = false;

	for (const mode of enrichedModes) {
		if (mode.code !== roadCode) {
			hasNonRoad = true;
			if (mode.yearBegin !== -Infinity && mode.yearBegin < begin) begin = mode.yearBegin;
			if (mode.yearEnd !== Infinity && mode.yearEnd > end) end = mode.yearEnd;
		}
	}

	const roadMode = enrichedModes.find((mode) => mode.code === roadCode);
	if (!hasNonRoad && roadMode) {
		begin = roadMode.yearBegin === -Infinity ? 2000 : roadMode.yearBegin;
		end = roadMode.yearEnd === Infinity ? 2000 : roadMode.yearEnd;
	} else if (roadMode) {
		if (roadMode.yearBegin !== -Infinity && roadMode.yearBegin > begin) {
			begin = roadMode.yearBegin;
		}
		if (roadMode.yearEnd !== Infinity && roadMode.yearEnd < end) {
			end = roadMode.yearEnd;
		}
	}

	if (!Number.isFinite(begin) || !Number.isFinite(end) || begin > end) {
		begin = 2000;
		end = 2000;
	}

	const years: number[] = [];
	for (let year = begin; year <= end; year += 1) {
		years.push(year);
	}

	// 3. Compute yearly speeds and alphas
	const yearlyData = new Map<number, ScientificYearlySpeeds>();

	for (const year of years) {
		const activeModes = enrichedModes.filter((mode) => year >= mode.yearBegin && year <= mode.yearEnd);
		const interpolators = new Map<number, (year: number) => number>();
		for (const mode of activeModes) {
			interpolators.set(mode.code, createSpeedInterpolator(mode.speedTab.map((p) => ({ year: p.year, speed: p.speedKPH }))));
		}

		const modeSpeeds = new Map<number, number>();

		for (const mode of activeModes) {
			const interpolator = interpolators.get(mode.code);
			const speed = interpolator ? interpolator(year) : 0;
			modeSpeeds.set(mode.code, speed);
		}

		const roadSpeed = modeSpeeds.get(roadCode);
		if (roadSpeed !== undefined && Number.isFinite(roadSpeed)) {
			for (const mode of activeModes) {
				if (mode.code === roadCode || !mode.terrestrial) continue;
				const speed = modeSpeeds.get(mode.code);
				if (speed !== undefined && speed < roadSpeed) {
					diagnostics.push({
						level: 'error',
						message: `Terrestrial transport mode "${mode.name}" (code ${mode.code}) is slower than Road in ${year}; clamped from ${speed} to ${roadSpeed} kph.`,
					});
					modeSpeeds.set(mode.code, roadSpeed);
				}
			}
		}

		let maxSpeed = 0;
		for (const speed of modeSpeeds.values()) {
			if (speed > maxSpeed) maxSpeed = speed;
		}

		const modeAlphas = new Map<number, number>();
		let terrestrialMinAlpha = Math.PI / 2;

		for (const mode of activeModes) {
			const speed = modeSpeeds.get(mode.code) ?? 0;
			const alpha = computeTransportAlpha(maxSpeed, speed);
			modeAlphas.set(mode.code, alpha);

			if (mode.terrestrial) {
				if (alpha < terrestrialMinAlpha) {
					terrestrialMinAlpha = alpha;
				}
			}
		}

		const roadAlpha = modeAlphas.get(roadCode) ?? Math.PI / 2;

		yearlyData.set(year, {
			year,
			maxSpeed,
			modeSpeeds,
			modeAlphas,
			terrestrialMinAlpha,
			roadAlpha,
		});
	}

	return {
		span: { begin, end },
		years,
		yearlyData,
		diagnostics,
	};
}
