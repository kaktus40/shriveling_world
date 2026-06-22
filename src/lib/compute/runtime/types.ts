/** Generic request posted to a worker-like runtime. */
export interface WorkerRequest {
	readonly type: string;
	readonly payload?: unknown;
}

/** Generic response emitted by a worker-like runtime. */
export interface WorkerResponse {
	readonly ok: boolean;
	readonly payload?: unknown;
}

