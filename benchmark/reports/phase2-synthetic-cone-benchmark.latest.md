# Phase 2 Synthetic Cone Benchmark

Cone-only benchmark on the synthetic 5000-city dataset. Dataset key is intentionally omitted from the report.

Cities: 5000
Edges: 175065
Years: 2000, 2004, 2008, 2012, 2016
Azimuth samples: 360
Sector count: 36
Neighbor limit: 100
Cone lengths: 2000000, 4000000, 7000000
Attenuation radians: 0.2617993877991494
Restriction mode: country-and-cones
Profiles: webgl2, webgpu
Treatments: bidirectional SL32/50/180, exhaustive SL360

Note: each measured run is preceded by an unmeasured warmup pass; readbacks are executed for validation only and excluded from the timings.

## Raw Samples

| Year | Cone length | Profile | Algorithm | SL | Prep | Alpha | Raw cones | Intersections | Final cones | Total |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2000 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 99 ms | 1,291 ms | 0 ms | 16 ms | 1,406 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 104 ms | 1,335 ms | 0 ms | 14 ms | 1,453 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 100 ms | 1,328 ms | 0 ms | 15 ms | 1,443 ms |
| 2000 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 104 ms | 1,287 ms | 0 ms | 14 ms | 1,405 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 105 ms | 1,372 ms | 0 ms | 15 ms | 1,492 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 94 ms | 1,330 ms | 0 ms | 13 ms | 1,437 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 92 ms | 1,232 ms | 0 ms | 13 ms | 1,337 ms |
| 2000 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 98 ms | 1,198 ms | 0 ms | 13 ms | 1,309 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 100 ms | 1,219 ms | 0 ms | 12 ms | 1,331 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 100 ms | 1,311 ms | 0 ms | 13 ms | 1,424 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 95 ms | 1,233 ms | 0 ms | 12 ms | 1,340 ms |
| 2000 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 118 ms | 1,570 ms | 0 ms | 18 ms | 1,706 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 119 ms | 1,515 ms | 0 ms | 17 ms | 1,651 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 124 ms | 1,551 ms | 0 ms | 15 ms | 1,690 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 120 ms | 1,530 ms | 0 ms | 15 ms | 1,665 ms |
| 2004 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 121 ms | 1,553 ms | 0 ms | 17 ms | 1,691 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 116 ms | 1,622 ms | 0 ms | 16 ms | 1,754 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 120 ms | 1,582 ms | 0 ms | 17 ms | 1,719 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 119 ms | 1,657 ms | 0 ms | 20 ms | 1,796 ms |
| 2004 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 116 ms | 1,657 ms | 0 ms | 14 ms | 1,787 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 125 ms | 1,527 ms | 0 ms | 17 ms | 1,669 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 131 ms | 1,586 ms | 0 ms | 18 ms | 1,735 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 127 ms | 1,566 ms | 0 ms | 17 ms | 1,710 ms |
| 2004 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 120 ms | 1,537 ms | 0 ms | 14 ms | 1,671 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 119 ms | 1,594 ms | 0 ms | 17 ms | 1,730 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 125 ms | 1,634 ms | 0 ms | 18 ms | 1,777 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 120 ms | 1,621 ms | 0 ms | 18 ms | 1,759 ms |
| 2008 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 128 ms | 1,725 ms | 0 ms | 17 ms | 1,870 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 125 ms | 1,525 ms | 0 ms | 27 ms | 1,677 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 117 ms | 1,531 ms | 0 ms | 17 ms | 1,665 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 123 ms | 1,642 ms | 0 ms | 16 ms | 1,781 ms |
| 2008 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 122 ms | 1,635 ms | 0 ms | 16 ms | 1,773 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 118 ms | 1,630 ms | 1 ms | 18 ms | 1,767 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 127 ms | 1,627 ms | 0 ms | 17 ms | 1,771 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 128 ms | 1,701 ms | 0 ms | 17 ms | 1,846 ms |
| 2008 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 127 ms | 1,691 ms | 0 ms | 16 ms | 1,834 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 121 ms | 1,550 ms | 0 ms | 15 ms | 1,686 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 123 ms | 1,612 ms | 0 ms | 17 ms | 1,752 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 123 ms | 1,558 ms | 0 ms | 16 ms | 1,697 ms |
| 2012 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 124 ms | 1,641 ms | 0 ms | 20 ms | 1,785 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 120 ms | 1,508 ms | 0 ms | 16 ms | 1,644 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 120 ms | 1,512 ms | 0 ms | 17 ms | 1,649 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 123 ms | 1,590 ms | 0 ms | 16 ms | 1,729 ms |
| 2012 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 136 ms | 1,630 ms | 0 ms | 17 ms | 1,783 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 116 ms | 1,499 ms | 0 ms | 17 ms | 1,632 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 118 ms | 1,586 ms | 1 ms | 18 ms | 1,723 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 119 ms | 1,545 ms | 0 ms | 19 ms | 1,683 ms |
| 2012 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 118 ms | 1,602 ms | 0 ms | 19 ms | 1,739 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 32 | 0 ms | 120 ms | 1,599 ms | 0 ms | 16 ms | 1,735 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 50 | 0 ms | 117 ms | 1,604 ms | 0 ms | 16 ms | 1,737 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 180 | 0 ms | 124 ms | 1,610 ms | 0 ms | 17 ms | 1,751 ms |
| 2016 | 2,000,000 | webgl2 | exhaustive | 360 | 0 ms | 122 ms | 1,550 ms | 0 ms | 15 ms | 1,687 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 32 | 0 ms | 122 ms | 1,611 ms | 0 ms | 16 ms | 1,749 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 50 | 0 ms | 122 ms | 1,623 ms | 0 ms | 16 ms | 1,761 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 180 | 0 ms | 125 ms | 1,637 ms | 0 ms | 16 ms | 1,778 ms |
| 2016 | 4,000,000 | webgl2 | exhaustive | 360 | 0 ms | 122 ms | 1,509 ms | 0 ms | 16 ms | 1,647 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 32 | 0 ms | 126 ms | 1,562 ms | 0 ms | 16 ms | 1,704 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 50 | 0 ms | 121 ms | 1,562 ms | 0 ms | 15 ms | 1,698 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 180 | 0 ms | 123 ms | 1,538 ms | 0 ms | 16 ms | 1,677 ms |
| 2016 | 7,000,000 | webgl2 | exhaustive | 360 | 0 ms | 127 ms | 1,645 ms | 0 ms | 16 ms | 1,788 ms |

## Duration Summary

| Profile | Algorithm | SL | Stage | Cone length | Min | Max | Mean | Std dev | Samples |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| webgl2 | bidirectional | 32 | pipelinePrepareMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 2,000,000 | 99 ms | 121 ms | 115.6 ms | 8.333 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 2,000,000 | 1,291 ms | 1,599 ms | 1,509.8 ms | 113.633 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 2,000,000 | 15 ms | 17 ms | 16.2 ms | 0.748 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 2,000,000 | 1,406 ms | 1,735 ms | 1,641.6 ms | 121.742 ms | 5 |
| webgl2 | bidirectional | 50 | pipelinePrepareMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 2,000,000 | 104 ms | 125 ms | 118.6 ms | 7.813 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 2,000,000 | 1,335 ms | 1,634 ms | 1,547.2 ms | 109.547 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 2,000,000 | 14 ms | 18 ms | 16 ms | 1.414 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 2,000,000 | 1,453 ms | 1,777 ms | 1,681.8 ms | 117.86 ms | 5 |
| webgl2 | bidirectional | 180 | pipelinePrepareMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 2,000,000 | 100 ms | 124 ms | 117.4 ms | 8.845 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 2,000,000 | 1,328 ms | 1,621 ms | 1,529.4 ms | 106.082 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 2,000,000 | 15 ms | 18 ms | 16.2 ms | 1.166 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 2,000,000 | 1,443 ms | 1,759 ms | 1,663 ms | 115.343 ms | 5 |
| webgl2 | exhaustive | 360 | pipelinePrepareMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 2,000,000 | 104 ms | 128 ms | 119.8 ms | 8.256 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 2,000,000 | 1,287 ms | 1,725 ms | 1,551.2 ms | 147.022 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 2,000,000 | 14 ms | 20 ms | 16.6 ms | 2.059 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 2,000,000 | 1,405 ms | 1,870 ms | 1,687.6 ms | 156.609 ms | 5 |
| webgl2 | bidirectional | 32 | pipelinePrepareMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 4,000,000 | 105 ms | 125 ms | 117.6 ms | 6.946 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 4,000,000 | 1,372 ms | 1,622 ms | 1,527.6 ms | 89.966 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 4,000,000 | 15 ms | 27 ms | 18 ms | 4.517 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 4,000,000 | 1,492 ms | 1,754 ms | 1,663.2 ms | 95.367 ms | 5 |
| webgl2 | bidirectional | 50 | pipelinePrepareMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 4,000,000 | 94 ms | 122 ms | 114.6 ms | 10.423 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 4,000,000 | 1,330 ms | 1,623 ms | 1,515.6 ms | 100.639 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 4,000,000 | 13 ms | 17 ms | 16 ms | 1.549 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 4,000,000 | 1,437 ms | 1,761 ms | 1,646.2 ms | 111.897 ms | 5 |
| webgl2 | bidirectional | 180 | pipelinePrepareMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 4,000,000 | 92 ms | 125 ms | 116.4 ms | 12.355 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 4,000,000 | 1,232 ms | 1,657 ms | 1,551.6 ms | 161.365 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 4,000,000 | 13 ms | 20 ms | 16.2 ms | 2.227 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 4,000,000 | 1,337 ms | 1,796 ms | 1,684.2 ms | 175.056 ms | 5 |
| webgl2 | exhaustive | 360 | pipelinePrepareMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 4,000,000 | 98 ms | 136 ms | 118.8 ms | 12.303 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 4,000,000 | 1,198 ms | 1,657 ms | 1,525.8 ms | 171.89 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 4,000,000 | 13 ms | 17 ms | 15.2 ms | 1.47 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 4,000,000 | 1,309 ms | 1,787 ms | 1,659.8 ms | 182.974 ms | 5 |
| webgl2 | bidirectional | 32 | pipelinePrepareMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 7,000,000 | 100 ms | 126 ms | 117 ms | 9.338 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 7,000,000 | 1,219 ms | 1,630 ms | 1,487.4 ms | 141.167 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 7,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 7,000,000 | 12 ms | 18 ms | 16 ms | 2.098 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 7,000,000 | 1,331 ms | 1,767 ms | 1,620.6 ms | 151.479 ms | 5 |
| webgl2 | bidirectional | 50 | pipelinePrepareMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 7,000,000 | 100 ms | 131 ms | 119.4 ms | 10.707 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 7,000,000 | 1,311 ms | 1,627 ms | 1,534.4 ms | 113.639 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 7,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 7,000,000 | 13 ms | 18 ms | 16.2 ms | 1.939 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 7,000,000 | 1,424 ms | 1,771 ms | 1,670.2 ms | 125.327 ms | 5 |
| webgl2 | bidirectional | 180 | pipelinePrepareMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 7,000,000 | 95 ms | 128 ms | 118.4 ms | 12.126 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 7,000,000 | 1,233 ms | 1,701 ms | 1,516.6 ms | 153.712 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 7,000,000 | 12 ms | 19 ms | 16.2 ms | 2.315 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 7,000,000 | 1,340 ms | 1,846 ms | 1,651.2 ms | 167.288 ms | 5 |
| webgl2 | exhaustive | 360 | pipelinePrepareMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 7,000,000 | 118 ms | 127 ms | 122 ms | 4.147 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 7,000,000 | 1,537 ms | 1,691 ms | 1,609 ms | 54.358 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 7,000,000 | 14 ms | 19 ms | 16.6 ms | 1.744 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 7,000,000 | 1,671 ms | 1,834 ms | 1,747.6 ms | 57.912 ms | 5 |

## Incoherence Summary

| Kind | Stage | Profile | Other profile | Algorithm | Other algorithm | SL | Other SL | Cone length | Min abs | Max abs | Mean abs | Std dev | Samples |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 2,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 4,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 32 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 50 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | intersections | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |
| algorithm | final-cones | webgl2 | webgl2 | bidirectional | exhaustive | 180 | 360 | 7,000,000 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 0.000e+0 | 5 |

## Worst Comparisons

- algorithm/intersections year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=4,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(50) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2000 cone=7,000,000 profile=webgl2 vs webgl2 algo=bidirectional(180) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
- algorithm/intersections year=2004 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=0.000e+0 mismatches=0
- algorithm/final-cones year=2004 cone=2,000,000 profile=webgl2 vs webgl2 algo=bidirectional(32) vs exhaustive(360) maxAbs=0.000e+0 meanAbs=NaN mismatches=0
