# App Profile Benchmark

Generated at: 2026-07-03T20:47:29.851Z

## Inputs

| Profile | Dataset | Cities | Edges | Countries | Dataset years | Tested years | Angular precision |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 2987 | 41 | 17 | n/a (0) | n/a |
| webgl2 | World_1M | 498 | 2987 | 41 | 17 | 1955, 1960, 1965, 1970, 1975 (5) | n/a |
| webgpu | World_1M | 498 | 2987 | 41 | 17 | 1955, 1960, 1965, 1970, 1975 (5) | n/a |

## Step Matrix

| Step | cpu | webgl2 | webgpu |
| --- | ---: | ---: | ---: |
| dataset-load | **224** | 2079 | 3560 |
| country-finalization | **6** | n/a | n/a |
| year-replay | n/a | **1732** | 1943 |
| projection-replay | n/a | **485** | 544 |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Year | Projection | Country replays | Step | Duration (ms) |
| --- | --- | ---: | --- | ---: | --- | ---: |
| cpu | World_1M | n/a | CPU oracle | n/a | dataset-load | 224 |
| cpu | World_1M | n/a | CPU oracle | n/a | country-finalization | 6 |
| webgl2 | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | dataset-load | 2079 |
| webgl2 | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | year-replay | 1732 |
| webgl2 | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | projection-replay | 485 |
| webgpu | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 10 | dataset-load | 3560 |
| webgpu | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 10 | year-replay | 1943 |
| webgpu | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 10 | projection-replay | 544 |

## Summary

- cpu: 230 ms total across 2 measured steps
- webgl2: 4296 ms total across 3 measured steps
- webgpu: 6047 ms total across 3 measured steps
