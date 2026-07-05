# App Profile Benchmark

Generated at: 2026-07-05T17:45:53.146Z

## Inputs

| Profile | Dataset | Cities | Edges | Countries | Dataset years | Tested years | Angular precision | Country replays | Cone replays | Cone descriptors |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| cpu | World_1M | 498 | 2987 | 41 | 111 | n/a (0) | n/a | n/a | n/a | n/a |
| webgl2 | World_1M | 498 | 2987 | 41 | 111 | 1921, 1922, 1923, 1924, 1925 (5) | n/a | 11 | 8 | 498 |
| webgpu | World_1M | 498 | 2987 | 41 | 111 | 1921, 1922, 1923, 1924, 1925 (5) | n/a | 11 | 8 | 498 |

## Step Matrix


### App / Preparation Pipeline

| Step | cpu | webgl2 | webgpu |
| --- | ---: | ---: | ---: |
| dataset-load | **311** | 3801 | 5486 |
| static-town-precompute | **241** | n/a | n/a |

### Country Pipeline

| Step | cpu | webgl2 | webgpu |
| --- | ---: | ---: | ---: |
| country-finalization | **6** | n/a | n/a |
| country-year-replay | n/a | **5140** | 5263 |
| country-projection-replay | n/a | **819** | 892 |

### Cone Pipeline

| Step | cpu | webgl2 | webgpu |
| --- | ---: | ---: | ---: |
| dynamic-town-precompute | **1** | n/a | n/a |
| raw-cones-precompute | **23** | n/a | n/a |
| cone-intersections-precompute | **3834** | n/a | n/a |
| final-cones-precompute | **9** | n/a | n/a |
| cone-year-replay | n/a | **5140** | 5263 |
| cone-projection-replay | n/a | **819** | 892 |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Year | Projection | Country replays | Cone replays | Step | Pipeline | Duration (ms) |
| --- | --- | ---: | --- | ---: | ---: | --- | --- | ---: |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | dataset-load | app | 311 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | static-town-precompute | app | 241 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | dynamic-town-precompute | cone | 1 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | raw-cones-precompute | cone | 23 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | cone-intersections-precompute | cone | 3834 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | final-cones-precompute | cone | 9 |
| cpu | World_1M | 2030 | CPU oracle | n/a | n/a | country-finalization | country | 6 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | dataset-load | app | 3801 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-year-replay | country | 5140 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-year-replay | cone | 5140 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-projection-replay | country | 819 |
| webgl2 | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-projection-replay | cone | 819 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | dataset-load | app | 5486 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-year-replay | country | 5263 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-year-replay | cone | 5263 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-projection-replay | country | 892 |
| webgpu | World_1M | 1925 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-projection-replay | cone | 892 |

## Summary

- cpu: 4425 ms total across 7 measured steps
- webgl2: 15719 ms total across 5 measured steps
- webgpu: 17796 ms total across 5 measured steps
