# App Profile Benchmark

Generated at: 2026-07-03T14:38:55.846Z

| Profile | Dataset | Year | Projection | Country replays | Step | Duration (ms) |
| --- | --- | ---: | --- | ---: | --- | ---: |
| cpu | World_1M | n/a | CPU oracle | n/a | dataset-load | 237 |
| cpu | World_1M | n/a | CPU oracle | n/a | country-finalization | 7 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 2088 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 148 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 516 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 3503 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 303 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 678 |

## Summary

- cpu: 244 ms total across 2 measured steps
- webgl2: 2752 ms total across 3 measured steps
- webgpu: 4484 ms total across 3 measured steps
