# App Profile Benchmark

Generated at: 2026-07-06T11:42:14.499Z

## Inputs

| Profile | Dataset | Cities | Edges | Countries | Dataset years | Tested years | Angular precision | Country replays | Cone replays | Cone descriptors |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| cpu | World_1M | 498 | 2987 | 41 | 111 | n/a (0) | n/a | n/a | n/a | n/a |
| webgl2 | World_1M | 498 | 2987 | 41 | 111 | 1921, 1922, 1923, 1924, 1925 (5) | n/a | 10 | 7 | 498 |
| webgpu | World_1M | 498 | 2987 | 41 | 111 | 1921, 1922, 1923, 1924, 1925 (5) | n/a | 11 | 8 | 498 |

## Step Matrix


### App / Preparation Pipeline

| Step | cpu | webgl2 | webgpu |
| --- | ---: | ---: | ---: |
| dataset-load | **292** | 3392 | 5861 |
| static-town-precompute | **223** | n/a | n/a |

### Country Pipeline

| Step | cpu | webgl2 | webgpu |
| --- | ---: | ---: | ---: |
| country-finalization | **6** | n/a | n/a |
| country-year-replay | n/a | **4685** | 5514 |
| country-projection-replay | n/a | 994 | **985** |

### Cone Pipeline

| Step | cpu | webgl2 | webgpu |
| --- | ---: | ---: | ---: |
| dynamic-town-precompute | **1** | n/a | n/a |
| raw-cones-precompute | **21** | n/a | n/a |
| cone-intersections-precompute | **3706** | n/a | n/a |
| final-cones-precompute | **9** | n/a | n/a |
| cone-year-replay | n/a | **4685** | 5514 |
| cone-projection-replay | n/a | 994 | **985** |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Year | Projection | Country replays | Cone replays | Step | Pipeline | Duration (ms) |
| --- | --- | ---: | --- | ---: | ---: | --- | --- | ---: |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | dataset-load | app | 292 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | static-town-precompute | app | 223 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | dynamic-town-precompute | cone | 1 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | raw-cones-precompute | cone | 21 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | cone-intersections-precompute | cone | 3706 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | final-cones-precompute | cone | 9 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | country-finalization | country | 6 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 10 | 7 | dataset-load | app | 3392 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 10 | 7 | country-year-replay | country | 4685 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 10 | 7 | cone-year-replay | cone | 4685 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 10 | 7 | country-projection-replay | country | 994 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 10 | 7 | cone-projection-replay | cone | 994 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | dataset-load | app | 5861 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-year-replay | country | 5514 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-year-replay | cone | 5514 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-projection-replay | country | 985 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-projection-replay | cone | 985 |

## Summary

- cpu: 4258 ms total across 7 measured steps
- webgl2: 14750 ms total across 5 measured steps
- webgpu: 18859 ms total across 5 measured steps
