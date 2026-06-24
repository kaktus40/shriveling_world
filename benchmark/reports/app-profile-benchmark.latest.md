# App Profile Benchmark

Generated at: 2026-06-24T15:08:10.237Z

| Profile | Dataset | Year | Projection | Country replays | Step | Duration (ms) |
| --- | --- | ---: | --- | ---: | --- | ---: |
| cpu | World_1M | n/a | CPU oracle | n/a | dataset-load | 365 |
| cpu | World_1M | n/a | CPU oracle | n/a | country-finalization | 8 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 2 | dataset-load | 4277 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 2 | year-replay | 90 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 2 | projection-replay | 3300 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 2 | dataset-load | 1036 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 2 | year-replay | 49 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 2 | projection-replay | 3955 |

## Summary

- cpu: 373 ms total across 2 measured steps
- webgl2: 7667 ms total across 3 measured steps
- webgpu: 5040 ms total across 3 measured steps
