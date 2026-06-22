/** Unit of work warmed in the background for WebGPU. */
export interface WebGpuWarmingTask {
	readonly year: number;
	readonly run: () => Promise<void>;
}

/** Small queue that warms yearly inputs when the browser has spare time. */
export class WarmingOrchestrator {
	private readonly queue: WebGpuWarmingTask[] = [];
	private running = false;

	enqueue(task: WebGpuWarmingTask): void {
		this.queue.push(task);
		this.schedulePump();
	}

	private schedulePump(): void {
		if (typeof requestIdleCallback === 'function') {
			requestIdleCallback(() => {
				void this.pump();
			});
			return;
		}
		setTimeout(() => {
			void this.pump();
		}, 0);
	}

	private async pump(): Promise<void> {
		if (this.running) {
			return;
		}
		this.running = true;
		try {
			while (this.queue.length > 0) {
				const task = this.queue.shift();
				if (task === undefined) {
					continue;
				}
				await task.run();
			}
		} finally {
			this.running = false;
		}
	}
}
