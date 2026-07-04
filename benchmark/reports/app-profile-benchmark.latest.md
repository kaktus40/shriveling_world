# App Profile Benchmark

Generated at: 2026-07-04T05:32:36.776Z

## Inputs

| Profile | Dataset | Cities | Edges | Countries | Dataset years | Tested years | Angular precision | Country replays | Cone replays | Cone descriptors |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| cpu | World_1M | 498 | 2987 | 41 | 17 | n/a (0) | n/a | n/a | n/a | n/a |
| webgl2 | World_1M | 498 | 2987 | 41 | 17 | 1955, 1960, 1965, 1970, 1975 (5) | n/a | 11 | 8 | 498 |
| webgpu | World_1M | 498 | 2987 | 41 | 17 | 1955, 1960, 1965, 1970, 1975 (5) | n/a | 11 | 8 | 498 |

## Step Matrix


### Country Pipeline

| Step | cpu | webgl2 | webgpu |
| --- | ---: | ---: | ---: |
| country-finalization | **9** | n/a | n/a |
| country-year-replay | n/a | **4763** | 5097 |
| country-projection-replay | n/a | **765** | 944 |

### Cone Pipeline

| Step | cpu | webgl2 | webgpu |
| --- | ---: | ---: | ---: |
| cone-year-replay | n/a | **4763** | 5097 |
| cone-projection-replay | n/a | **765** | 944 |

Smallest duration per row is bold.

## Timing Details

| Profile | Dataset | Year | Projection | Country replays | Cone replays | Step | Pipeline | Duration (ms) |
| --- | --- | ---: | --- | ---: | ---: | --- | --- | ---: |
| cpu | World_1M | n/a | CPU oracle | n/a | n/a | dataset-load | app | 302 |
| cpu | World_1M | n/a | CPU oracle | n/a | n/a | country-finalization | country | 9 |
| webgl2 | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | dataset-load | app | 3375 |
| webgl2 | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-year-replay | country | 4763 |
| webgl2 | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-year-replay | cone | 4763 |
| webgl2 | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-projection-replay | country | 765 |
| webgl2 | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-projection-replay | cone | 765 |
| webgpu | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | dataset-load | app | 4714 |
| webgpu | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-year-replay | country | 5097 |
| webgpu | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-year-replay | cone | 5097 |
| webgpu | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | country-projection-replay | country | 944 |
| webgpu | World_1M | 1975 | Mercator → Winkel Tripel at 40% | 11 | 8 | cone-projection-replay | cone | 944 |

## Summary

- cpu: 311 ms total across 2 measured steps
- webgl2: 14431 ms total across 5 measured steps
- webgpu: 16796 ms total across 5 measured steps
