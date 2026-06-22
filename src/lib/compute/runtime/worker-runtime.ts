import type { WorkerRequest, WorkerResponse } from './types';

/** Minimal worker-like contract used in tests and fallbacks. */
export interface InprocessWorker {
	post(request: WorkerRequest): Promise<WorkerResponse>;
}

/** Creates a lightweight in-process worker fallback. */
export function createInprocessWorker(): InprocessWorker {
	return {
		async post(request: WorkerRequest): Promise<WorkerResponse> {
			return {
				ok: true,
				payload: request.payload,
			};
		},
	};
}

