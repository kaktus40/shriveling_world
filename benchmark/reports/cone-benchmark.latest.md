# Cone Pipeline Benchmark

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 228 |
| cpu | World_1M | 498 | 72 | cone-finalization | 4208 |
| webgl2 | World_1M | 498 | 72 | dataset-load | 154 |
| webgl2 | World_1M | 498 | 72 | cone-finalization | 88 |

## Summary

- cpu: 4436 ms total across 2 measured steps
- webgl2: 242 ms total across 2 measured steps