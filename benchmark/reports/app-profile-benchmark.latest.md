# App Profile Benchmark

Generated at: 2026-07-03T04:27:09.100Z

| Profile | Dataset | Year | Projection | Country replays | Step | Duration (ms) |
| --- | --- | ---: | --- | ---: | --- | ---: |
| cpu | World_1M | n/a | CPU oracle | n/a | dataset-load | 295 |
| cpu | World_1M | n/a | CPU oracle | n/a | country-finalization | 5 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 2031 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 160 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 518 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 3625 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 168 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 511 |

## Summary

- cpu: 300 ms total across 2 measured steps
- webgl2: 2709 ms total across 3 measured steps
- webgpu: 4304 ms total across 3 measured steps
