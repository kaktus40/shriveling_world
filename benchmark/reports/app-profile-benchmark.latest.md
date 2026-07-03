# App Profile Benchmark

Generated at: 2026-07-03T11:37:13.663Z

| Profile | Dataset | Year | Projection | Country replays | Step | Duration (ms) |
| --- | --- | ---: | --- | ---: | --- | ---: |
| cpu | World_1M | n/a | CPU oracle | n/a | dataset-load | 223 |
| cpu | World_1M | n/a | CPU oracle | n/a | country-finalization | 6 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 1977 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 141 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 474 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 3399 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 138 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 523 |

## Summary

- cpu: 229 ms total across 2 measured steps
- webgl2: 2592 ms total across 3 measured steps
- webgpu: 4060 ms total across 3 measured steps
