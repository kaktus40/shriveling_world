export type PipelineEvent =
    | { type: 'raw-cones-pending'; pending: boolean }
    | { type: 'replay-settled' };

type Listener = (event: PipelineEvent) => void;

export class PipelineEventBus {
    private listeners: Set<Listener> = new Set();

    on(listener: Listener): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    emit(event: PipelineEvent): void {
        for (const listener of this.listeners) {
            listener(event);
        }
    }

    dispose(): void {
        this.listeners.clear();
    }
}