# App Profile Benchmark

Generated at: 2026-07-02T20:53:59.493Z

| Profile | Dataset | Year | Projection | Country replays | Step | Duration (ms) |
| --- | --- | ---: | --- | ---: | --- | ---: |
| cpu | World_1M | n/a | CPU oracle | n/a | dataset-load | 326 |
| cpu | World_1M | n/a | CPU oracle | n/a | country-finalization | 8 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 2171 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 151 |
| webgl2 | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 544 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | dataset-load | 4944 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | year-replay | 172 |
| webgpu | World_1M | 1955 | Mercator → Winkel Tripel at 40% | 6 | projection-replay | 475 |

## Summary

- cpu: 334 ms total across 2 measured steps
- webgl2: 2866 ms total across 3 measured steps
- webgpu: 5591 ms total across 3 measured steps
