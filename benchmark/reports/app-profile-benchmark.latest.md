# App Profile Benchmark

Generated at: 2026-07-03T04:41:13.650Z

| Profile | Dataset | Year | Projection | Country replays | Step | Duration (ms) |
| --- | --- | ---: | --- | ---: | --- | ---: |
| cpu | World_1M | n/a | CPU oracle | n/a | dataset-load | 333 |
| cpu | World_1M | n/a | CPU oracle | n/a | country-finalization | 7 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 2242 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 162 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 516 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 5 | dataset-load | 3742 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 5 | year-replay | 273 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 5 | projection-replay | 527 |

## Summary

- cpu: 340 ms total across 2 measured steps
- webgl2: 2920 ms total across 3 measured steps
- webgpu: 4542 ms total across 3 measured steps
