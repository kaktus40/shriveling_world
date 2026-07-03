# App Profile Benchmark

Generated at: 2026-07-03T04:45:07.435Z

| Profile | Dataset | Year | Projection | Country replays | Step | Duration (ms) |
| --- | --- | ---: | --- | ---: | --- | ---: |
| cpu | World_1M | n/a | CPU oracle | n/a | dataset-load | 337 |
| cpu | World_1M | n/a | CPU oracle | n/a | country-finalization | 7 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 2258 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 166 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 517 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 4140 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 163 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 468 |

## Summary

- cpu: 344 ms total across 2 measured steps
- webgl2: 2941 ms total across 3 measured steps
- webgpu: 4771 ms total across 3 measured steps
