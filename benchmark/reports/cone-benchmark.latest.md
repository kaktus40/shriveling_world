# Cone Pipeline Benchmark

| Profile | Dataset | Cities | Samples | Step | Duration (ms) |
| --- | --- | ---: | ---: | --- | ---: |
| cpu | World_1M | 498 | 72 | dataset-load | 201 |
| cpu | World_1M | 498 | 72 | cone-finalization | 4219 |
| webgl2 | World_1M | 498 | 72 | dataset-load | 3556 |
| webgl2 | World_1M | 498 | 72 | cone-finalization | 4087 |

## Summary

- cpu: 4420 ms total across 2 measured steps
- webgl2: 7643 ms total across 2 measured steps