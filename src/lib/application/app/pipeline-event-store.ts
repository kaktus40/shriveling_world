import { writable, derived } from 'svelte/store';
import { PipelineEventBus, type PipelineEvent } from './pipeline-event-bus';

export function createPipelineEventStore() {
    const bus = new PipelineEventBus();
    const rawConesPending = writable(false);
    const replaySettled = writable(false);

    bus.on((event: PipelineEvent) => {
        if (event.type === 'raw-cones-pending') {
            rawConesPending.set(event.pending);
        }
        if (event.type === 'replay-settled') {
            replaySettled.set(true);
        }
    });

    return {
        bus,
        rawConesPending: { subscribe: rawConesPending.subscribe },
        replaySettled: { subscribe: replaySettled.subscribe },
    };
}

export type PipelineEventStore = ReturnType<typeof createPipelineEventStore>;