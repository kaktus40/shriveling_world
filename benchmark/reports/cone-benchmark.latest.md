# Cone Pipeline Benchmark

## Inputs

| Profile | Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape | Restriction |
| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| webgpu | World_1M | 498 | 2987 | 111 | 2026, 2027, 2028, 2029, 2030 (5) | 5° | 72 | 400000 | 4 | 64 | complex | country-and-cones |

## Step Matrix

| Step | webgpu |
| --- | ---: |
| dataset-load | **637** |
| raw-prepare | **3** |
| raw-dispatch-readback | **172** |
| intersections-prepare | **3** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| webgpu | World_1M | 0 | 72 | dataset-load | 637 |
| webgpu | World_1M | 0 | 72 | raw-prepare | 3 |
| webgpu | World_1M | 0 | 72 | raw-dispatch-readback | 172 |
| webgpu | World_1M | 0 | 72 | intersections-prepare | 3 |

## Summary

- webgpu: 815 ms total

### Correctness

| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |
| --- | ---: | ---: | ---: | ---: | ---: |