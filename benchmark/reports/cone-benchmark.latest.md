# Cone Pipeline Benchmark

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 3418 |
| cpu | World_1M | 498 | 72 | cone-finalization | 4159 |
| webgl2 | World_1M | 498 | 72 | dataset-load | 3792 |
| webgl2 | World_1M | 498 | 72 | cone-finalization | 67 |

## Summary

- cpu: 7577 ms total across 2 measured steps
- webgl2: 3859 ms total across 2 measured steps