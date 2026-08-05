export interface ReplayTicket {
    readonly id: number;
    readonly timestamp: number;
    readonly input: any;
    readonly resolve: (value: any) => void;
    readonly reject: (reason: any) => void;
}

export class ReplayCoordinator {
    private queue: ReplayTicket[] = [];
    private activeTicket: ReplayTicket | null = null;
    private nextId = 0;
    private isDisposed = false;
    private readonly timeoutMs: number;

    constructor(
        private readonly execute: (input: any) => Promise<any>,
        timeoutMs = 30_000,
    ) {
        this.timeoutMs = timeoutMs;
    }

    async request(input: any): Promise<any> {
        if (this.isDisposed) throw new Error('Coordinator disposed');

        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            if (this.queue.length > 0) {
                this.queue = [];
            }

            this.queue.push({ id, timestamp: Date.now(), input, resolve, reject });
            this.process();
        });
    }

    private async process() {
        if (this.activeTicket || this.queue.length === 0 || this.isDisposed) return;

        this.activeTicket = this.queue.shift()!;
        const ticket = this.activeTicket;

        const timeout = setTimeout(() => {
            ticket.reject(new Error(`ReplayCoordinator timeout: ${this.timeoutMs}ms elapsed`));
        }, this.timeoutMs);

        try {
            const result = await this.execute(ticket.input);
            clearTimeout(timeout);
            ticket.resolve(result);
        } catch (e) {
            clearTimeout(timeout);
            ticket.reject(e);
        } finally {
            this.activeTicket = null;
            this.process();
        }
    }

    dispose() {
        this.isDisposed = true;
        this.queue = [];
    }
}
