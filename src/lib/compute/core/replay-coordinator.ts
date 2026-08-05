export interface ReplayTicket {
    readonly id: number;
    readonly timestamp: number;
    readonly input: any; // Generic input
    readonly resolve: (value: any) => void;
    readonly reject: (reason: any) => void;
}

export class ReplayCoordinator {
    private queue: ReplayTicket[] = [];
    private activeTicket: ReplayTicket | null = null;
    private nextId = 0;
    private isDisposed = false;

    constructor(private readonly execute: (input: any) => Promise<any>) {}

    async request(input: any): Promise<any> {
        if (this.isDisposed) throw new Error('Coordinator disposed');
        
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            // Coalescence: si on a déjà une requête en attente, on écrase l'input
            // pour ne garder que la plus récente (LIFO)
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
        try {
            const result = await this.execute(this.activeTicket.input);
            this.activeTicket.resolve(result);
        } catch (e) {
            this.activeTicket.reject(e);
        } finally {
            this.activeTicket = null;
            this.process(); // Process next in queue
        }
    }

    dispose() {
        this.isDisposed = true;
        this.queue = [];
    }
}
