# Strategy For Compute Factorization And Mutualization

This document records the recommended simplification strategy for the compute stack.

## Conclusion

Yes, the code can be simplified and partially mutualized.

The right target is not a single runtime abstraction that hides WebGL2 and WebGPU behind the same low-level API. That would flatten important differences and usually makes the code harder to maintain.

The right target is:

- shared contracts for inputs, outputs, stage replay rules, and diagnostics;
- shared math, projection, validation, and buffer-layout helpers;
- shared stage orchestration and invalidation rules;
- backend-specific execution layers that stay thin and predictable;
- optional WebGL2 helper libraries only if they reduce boilerplate without obscuring the compute flow.

## Short Answer About `twgl`

`twgl` can help on the WebGL2 side by reducing shader/program/buffer boilerplate.

It does not solve the WebGPU side, so it cannot be the main mutualization layer for the whole compute stack.

Using `twgl` only for WebGL2 would create a partial asymmetry:

- WebGL2 code would become more compact;
- WebGPU code would still need its own pipeline/bind-group/resource code;
- the real shared logic would still need to live elsewhere.

For this project, the better investment is to factor the common compute semantics first and keep the renderer-specific plumbing small.

## Recommended Factorization Layers

### 1. Canonical contracts

Keep one shared vocabulary for:

- compute profiles;
- stages;
- replay rules;
- stage inputs and outputs;
- final cone restriction modes;
- projection mixes;
- yearly cache contracts;
- diagnostics and benchmark reports.

This is already the right place to share code because both WebGL2 and WebGPU consume the same runtime meaning.

### 2. Shared math and data helpers

Keep all formulas, projections, and coordinate helpers in common modules.

This includes:

- angle helpers;
- projection formulas;
- spherical helpers;
- vector helpers;
- encoding helpers for shader-friendly enums and modes;
- buffer validation and comparison helpers.

These helpers should be imported by CPU, WebGL2, WebGPU, and documentation examples when relevant.

### 3. Shared stage orchestration

The runtime should keep the stage replay rules in one place.

The backends should receive:

- the current compute input;
- the selected profile;
- the stage filter;
- the projection mix;
- the year;
- the final cone restriction mode;
- the cached annual data.

The backend should not decide its own replay semantics independently.

### 4. Thin backend adapters

WebGL2 and WebGPU should each keep:

- resource creation;
- pipeline or program compilation;
- buffer creation;
- bind setup;
- dispatch / draw execution;
- readback / validation;

but nothing more.

The backend-specific code should not duplicate business decisions already present in CPU or shared compute code.

### 5. Renderer adapters

The Babylon-facing code should consume render-ready data only.

The renderer should not reconstruct compute semantics.

It should only:

- build meshes;
- reuse meshes when topology is stable;
- update vertex data when the compute replay changes;
- dispose obsolete meshes when the dataset changes.

## What To Factor First

The highest-value simplifications are:

1. Shared final-cone restriction encoding.
2. Shared projection parameter packing.
3. Shared yearly cache contracts.
4. Shared stage invalidation / replay decisions.
5. Shared buffer contract descriptions for WebGL2 and WebGPU.
6. Shared validation helpers for CPU-vs-GPU comparisons.

These are the places where duplication already exists and where one bug can affect all backends.

## What Not To Over-Factor

Do not force the following into one generic abstraction too early:

- WebGL2 transform feedback and WebGPU compute passes;
- WebGL2 uniforms / vertex attributes and WebGPU bind groups / storage buffers;
- shader compilation APIs;
- readback APIs;
- backend-specific resource caching.

Those concepts are close, but they are not the same.

If the abstraction becomes too wide, it will hide the differences that matter for debugging shader issues and context availability problems.

## Practical Recommendation

### Preferred approach

Introduce a small shared layer made of:

- canonical contracts;
- buffer and shader helpers;
- pass descriptors;
- replay logic;
- validation utilities.

Then keep the WebGL2 and WebGPU backends as separate execution adapters that consume the shared contracts.

### Optional WebGL2 helper library

If the remaining WebGL2 boilerplate still feels too large after the shared layer is in place, use a helper library such as `twgl` only for:

- program compilation;
- uniform binding;
- buffer setup;
- VAO setup.

Use it only if it does not obscure the current pass structure.

## Suggested Migration Plan

1. Freeze the canonical contracts.
2. Extract any remaining duplicated packing logic into shared helpers.
3. Keep shader sources per backend, but factor shared math snippets.
4. Keep stage invalidation and replay rules in shared runtime code.
5. Simplify WebGL2 buffer/program setup only if the remaining code still looks repetitive after the shared refactor.
6. Re-run the full test matrix after each extraction.

## Expected Result

The final code should read like this:

- shared runtime meaning in one place;
- backend-specific GPU mechanics in one place per backend;
- Babylon rendering isolated from compute internals;
- documentation aligned with the same vocabulary.

That gives a cleaner codebase without pretending WebGL2 and WebGPU are identical.
