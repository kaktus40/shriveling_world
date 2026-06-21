import {
	inspectDatasetFiles,
	resolveDatasetManifest,
	prepareDataset,
} from '../../domain/data';
import {
	computeStaticTownPrecomputeCpu,
	computeDynamicTownPrecomputeForYearCpu,
	computeRawConePrecomputeCpu,
	computeFinalConePrecomputeCpu,
	computeFinalCurveVertexBufferCpu,
	prepareCurveGeometryInput,
	computeFinalCountryPrecomputeCpu,
} from '../../domain/precompute';
import { runCpuConeIntersectionStage } from '../cpu/cone';
import type { WorkerRequest, WorkerResponse } from './types';

/** Helper for main-thread code to build a worker and handle simple RPC-style messages. */
export function createComputeWorker(scriptUrl?: string) {
	let resolved: string | undefined = scriptUrl;
	if (!resolved) {
		try {
			resolved = new URL('../../../workers/compute-worker.ts', import.meta.url).href;
		} catch {
			resolved = undefined;
		}
	}

	const WorkerCtor = (globalThis as any).Worker;
	if (WorkerCtor && resolved) {
		try {
			const worker = new WorkerCtor(resolved, { type: 'module' });
			const pending = new Map<string, (res: WorkerResponse) => void>();
			worker.onmessage = (ev: MessageEvent) => {
				const msg = ev.data as WorkerResponse;
				const cb = pending.get(msg.id);
				if (cb) {
					cb(msg);
					pending.delete(msg.id);
				}
			};
			return {
				post(req: WorkerRequest) {
					return new Promise<WorkerResponse>((resolve) => {
						pending.set(req.id, resolve);
						try {
							const transferList: Transferable[] = [];
							const seen = new WeakSet();
							function collect(v: any) {
								if (!v || typeof v !== 'object') return;
								if (seen.has(v)) return;
								seen.add(v);
								if (v instanceof ArrayBuffer) {
									transferList.push(v);
									return;
								}
								if (ArrayBuffer.isView(v)) {
									transferList.push(v.buffer);
									return;
								}
								if (Array.isArray(v)) {
									for (const e of v) collect(e);
									return;
								}
								for (const key of Object.keys(v)) collect(v[key]);
							}
							if (req.payload) collect(req.payload);
							if (transferList.length > 0) {
								worker.postMessage(req, transferList);
							} else {
								worker.postMessage(req);
							}
						} catch {
							try {
								worker.postMessage(req);
							} catch {
								// ignore
							}
						}
					});
				},
				terminate() {
					worker.terminate();
				},
			};
		} catch {
			// fall through to the in-process worker
		}
	}

	return createInprocessWorker();
}

/** Lightweight in-process worker fallback that executes compute tasks synchronously. */
export function createInprocessWorker() {
	return {
		async post(req: WorkerRequest): Promise<WorkerResponse> {
			try {
				if (req.type === 'ping') {
					return { id: req.id, ok: true, type: 'pong' };
				}
				if (req.type === 'parse') {
					const files = req.payload as { name: string; text: string }[];
					const inspected = inspectDatasetFiles(files);
					const manifest = resolveDatasetManifest(inspected);
					const prepared = prepareDataset({ files: files as any, manifest } as any);
					return { id: req.id, ok: true, type: 'result', payload: { inspected, manifest, prepared } };
				}
				if (req.type === 'compute') {
					const payload = req.payload as any;
					switch (payload.action) {
						case 'staticTown': {
							const { staticTownInput, staticTownOptions } = payload;
							const val = computeStaticTownPrecomputeCpu(staticTownInput, staticTownOptions);
							return { id: req.id, ok: true, type: 'result', payload: val };
						}
						case 'dynamicTown': {
							const { preparedDataset, staticTown, year } = payload;
							const val = computeDynamicTownPrecomputeForYearCpu(preparedDataset, staticTown, year);
							return { id: req.id, ok: true, type: 'result', payload: val };
						}
						case 'rawCones': {
							const { staticTown, dynamicTown, options } = payload;
							const val = computeRawConePrecomputeCpu(staticTown, dynamicTown, options);
							return { id: req.id, ok: true, type: 'result', payload: val };
						}
						case 'coneIntersections': {
							const { staticTown, rawCones, dynamicTown, strategy, options } = payload;
							const val = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, strategy, options);
							return { id: req.id, ok: true, type: 'result', payload: val };
						}
						case 'finalCones': {
							const { coneIntersections, rawCones, boundaryRaycast, projection, earthRadiusMeters, finalConeRestrictionMode } = payload;
							const val = computeFinalConePrecomputeCpu(
								coneIntersections,
								rawCones,
								boundaryRaycast,
								earthRadiusMeters,
								finalConeRestrictionMode,
								projection?.settings ? projection : undefined,
							);
							return { id: req.id, ok: true, type: 'result', payload: val };
						}
						case 'finalCountries': {
							const { boundaryPrecompute, projection } = payload;
							const val = computeFinalCountryPrecomputeCpu(
								boundaryPrecompute,
								projection?.settings ? projection : undefined,
							);
							return { id: req.id, ok: true, type: 'result', payload: val };
						}
						case 'finalCurves': {
							const { curvePrecompute, projection, options } = payload;
							const val = computeFinalCurveVertexBufferCpu(
								prepareCurveGeometryInput(curvePrecompute, options),
								projection,
							);
							return { id: req.id, ok: true, type: 'result', payload: val };
						}
						default:
							return { id: req.id, ok: false, type: 'error', payload: 'unknown compute action' };
					}
				}
				return { id: req.id, ok: false, type: 'error', payload: 'unhandled request type' };
			} catch (e: any) {
				return { id: req.id, ok: false, type: 'error', payload: String(e && e.message ? e.message : e) };
			}
		},
	};
}
