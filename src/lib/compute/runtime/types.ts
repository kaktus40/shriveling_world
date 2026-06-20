/** Minimal request protocol shared by the compute worker and the in-process fallback. */
export type WorkerRequest = {
	id: string;
	type: 'compute' | 'parse' | 'ping';
	payload?: unknown;
};

/** Minimal response protocol shared by the compute worker and the in-process fallback. */
export type WorkerResponse = {
	id: string;
	ok: boolean;
	type: 'result' | 'error' | 'pong';
	payload?: unknown;
};
