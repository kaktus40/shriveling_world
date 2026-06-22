# App Fluidity Rebuild Plan

This branch is a clean restart for the operational `app` surface.

The migration branch at `/home/abdou/workspace/shriveling_world_migration` remains
the reference implementation for:

- kernel contracts;
- replay rules;
- stage matrix;
- Babylon adapter expectations;
- documented runtime behavior.

## Objective

Rebuild the application around one priority only: fluidity.

The app must feel immediate when the user changes:

- year;
- projection mix;
- projection parameters;
- compute profile;
- display toggles.

The target behavior is the historical `master` model:

- one persistent runtime per profile;
- one persistent scene context;
- one stable set of programs and buffers;
- minimal replay from the first affected stage;
- no full reload for local interaction changes.

## Reference Rules

The following rules are fixed by the migration documentation and must be
respected in the rebuild:

- `dynamic-town-precompute` owns the year-keyed cache;
- `raw-cones-precompute` is the first replay point for year changes;
- `final-cones-precompute` owns the four-state global restriction mode;
- `final-countries-precompute` and `final-curves-precompute` consume the same
  projection pair contract;
- Babylon receives ready-to-display geometry and must not recreate the full
  scene on each interaction;
- the CPU profile remains the oracle and the fallback for characterization.

## Rebuild Phases

### Phase 1: Minimal shell

- restore only the application shell structure;
- keep a single visible landing surface for `app`;
- wire a dummy loading path and a blank scene placeholder;
- ensure no automatic dataset loading happens on route entry.

### Phase 2: Persistent runtime

- recreate the compute runtime as a long-lived object;
- warm all eligible profiles at startup;
- preserve contexts, programs, and textures;
- make year and projection updates mutate inputs only.

### Phase 3: Replay boundaries

- split dataset load from runtime replay;
- isolate the minimal replay chain for year changes;
- isolate the minimal replay chain for projection changes;
- keep the replay scheduler coalesced and deterministic.

### Phase 4: Babylon adapters

- reintroduce city, country, cone, and curve adapters one family at a time;
- keep mesh creation and mesh refresh responsibilities explicit;
- avoid decorative scene objects that do not support the business geometry.

### Phase 5: Tests and measurements

- add reduced-dataset e2e coverage first;
- validate Babylon mesh generation after dataset load;
- validate year and projection replay latency;
- compare the new behavior against the historical `master` reference.

## Working Rule

Do not rebuild convenience features before the fluidity baseline is restored.
If a feature increases orchestration cost without improving the render flow,
it stays out until the baseline is stable.
