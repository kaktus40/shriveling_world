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

## Raw Samples

| Year | Cone length | Profile | Algorithm | SL | Prep | Alpha | Raw cones | Intersections | Final cones | Total |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2000 | 2,000,000 | webgl2 | bidirectional | 32 | 857 ms | 179 ms | 1,637 ms | 1 ms | 19 ms | 2,693 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 50 | 33 ms | 131 ms | 1,596 ms | 0 ms | 15 ms | 1,775 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 180 | 35 ms | 131 ms | 1,610 ms | 0 ms | 17 ms | 1,793 ms |
| 2000 | 2,000,000 | webgl2 | exhaustive | 360 | 34 ms | 125 ms | 1,652 ms | 0 ms | 19 ms | 1,830 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 32 | 834 ms | 144 ms | 1,679 ms | 1 ms | 18 ms | 2,676 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 50 | 67 ms | 139 ms | 1,684 ms | 0 ms | 18 ms | 1,908 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 180 | 32 ms | 125 ms | 1,636 ms | 0 ms | 18 ms | 1,811 ms |
| 2000 | 4,000,000 | webgl2 | exhaustive | 360 | 71 ms | 121 ms | 1,541 ms | 0 ms | 16 ms | 1,749 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 32 | 842 ms | 132 ms | 1,670 ms | 0 ms | 17 ms | 2,661 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 50 | 33 ms | 150 ms | 1,703 ms | 1 ms | 16 ms | 1,903 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 180 | 31 ms | 126 ms | 1,542 ms | 0 ms | 17 ms | 1,716 ms |
| 2000 | 7,000,000 | webgl2 | exhaustive | 360 | 99 ms | 133 ms | 1,644 ms | 0 ms | 16 ms | 1,892 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 32 | 36 ms | 125 ms | 1,562 ms | 0 ms | 18 ms | 1,741 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 50 | 871 ms | 164 ms | 1,619 ms | 0 ms | 12 ms | 2,666 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 180 | 64 ms | 149 ms | 1,611 ms | 0 ms | 16 ms | 1,840 ms |
| 2004 | 2,000,000 | webgl2 | exhaustive | 360 | 73 ms | 132 ms | 1,557 ms | 0 ms | 17 ms | 1,779 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 32 | 844 ms | 189 ms | 1,651 ms | 0 ms | 17 ms | 2,701 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 50 | 33 ms | 121 ms | 1,642 ms | 0 ms | 17 ms | 1,813 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 180 | 35 ms | 134 ms | 1,560 ms | 0 ms | 22 ms | 1,751 ms |
| 2004 | 4,000,000 | webgl2 | exhaustive | 360 | 29 ms | 119 ms | 1,583 ms | 0 ms | 16 ms | 1,747 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 32 | 835 ms | 188 ms | 1,511 ms | 0 ms | 16 ms | 2,550 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 50 | 36 ms | 122 ms | 1,531 ms | 0 ms | 16 ms | 1,705 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 180 | 67 ms | 128 ms | 1,576 ms | 1 ms | 22 ms | 1,794 ms |
| 2004 | 7,000,000 | webgl2 | exhaustive | 360 | 67 ms | 121 ms | 1,470 ms | 0 ms | 16 ms | 1,674 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 32 | 514 ms | 117 ms | 1,483 ms | 0 ms | 16 ms | 2,130 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 50 | 65 ms | 127 ms | 1,572 ms | 0 ms | 15 ms | 1,779 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 180 | 32 ms | 127 ms | 1,517 ms | 0 ms | 16 ms | 1,692 ms |
| 2008 | 2,000,000 | webgl2 | exhaustive | 360 | 70 ms | 118 ms | 1,591 ms | 0 ms | 16 ms | 1,795 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 32 | 33 ms | 180 ms | 1,496 ms | 0 ms | 15 ms | 1,724 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 50 | 38 ms | 122 ms | 1,495 ms | 0 ms | 16 ms | 1,671 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 180 | 29 ms | 116 ms | 1,609 ms | 0 ms | 16 ms | 1,770 ms |
| 2008 | 4,000,000 | webgl2 | exhaustive | 360 | 831 ms | 127 ms | 1,666 ms | 0 ms | 12 ms | 2,636 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 32 | 831 ms | 188 ms | 1,701 ms | 0 ms | 16 ms | 2,736 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 50 | 36 ms | 123 ms | 1,666 ms | 0 ms | 16 ms | 1,841 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 180 | 31 ms | 124 ms | 1,626 ms | 0 ms | 16 ms | 1,797 ms |
| 2008 | 7,000,000 | webgl2 | exhaustive | 360 | 34 ms | 136 ms | 1,641 ms | 0 ms | 17 ms | 1,828 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 32 | 835 ms | 124 ms | 1,632 ms | 0 ms | 17 ms | 2,608 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 50 | 39 ms | 129 ms | 1,536 ms | 0 ms | 15 ms | 1,719 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 180 | 33 ms | 125 ms | 1,625 ms | 0 ms | 16 ms | 1,799 ms |
| 2012 | 2,000,000 | webgl2 | exhaustive | 360 | 33 ms | 124 ms | 1,679 ms | 0 ms | 17 ms | 1,853 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 32 | 831 ms | 201 ms | 1,606 ms | 1 ms | 16 ms | 2,655 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 50 | 34 ms | 137 ms | 1,528 ms | 0 ms | 17 ms | 1,716 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 180 | 34 ms | 125 ms | 1,571 ms | 0 ms | 16 ms | 1,746 ms |
| 2012 | 4,000,000 | webgl2 | exhaustive | 360 | 40 ms | 131 ms | 1,638 ms | 0 ms | 15 ms | 1,824 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 32 | 839 ms | 202 ms | 1,497 ms | 0 ms | 17 ms | 2,555 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 50 | 30 ms | 117 ms | 1,628 ms | 0 ms | 17 ms | 1,792 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 180 | 38 ms | 127 ms | 1,538 ms | 0 ms | 17 ms | 1,720 ms |
| 2012 | 7,000,000 | webgl2 | exhaustive | 360 | 36 ms | 127 ms | 1,631 ms | 0 ms | 16 ms | 1,810 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 32 | 838 ms | 219 ms | 1,671 ms | 0 ms | 15 ms | 2,743 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 50 | 44 ms | 128 ms | 1,556 ms | 0 ms | 16 ms | 1,744 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 180 | 34 ms | 129 ms | 1,640 ms | 0 ms | 14 ms | 1,817 ms |
| 2016 | 2,000,000 | webgl2 | exhaustive | 360 | 30 ms | 122 ms | 1,520 ms | 0 ms | 15 ms | 1,687 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 32 | 833 ms | 207 ms | 1,585 ms | 0 ms | 16 ms | 2,641 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 50 | 47 ms | 121 ms | 1,601 ms | 0 ms | 16 ms | 1,785 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 180 | 34 ms | 138 ms | 1,675 ms | 0 ms | 20 ms | 1,867 ms |
| 2016 | 4,000,000 | webgl2 | exhaustive | 360 | 40 ms | 142 ms | 1,608 ms | 0 ms | 16 ms | 1,806 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 32 | 833 ms | 205 ms | 1,519 ms | 0 ms | 16 ms | 2,573 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 50 | 66 ms | 128 ms | 1,615 ms | 0 ms | 16 ms | 1,825 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 180 | 30 ms | 127 ms | 1,655 ms | 0 ms | 18 ms | 1,830 ms |
| 2016 | 7,000,000 | webgl2 | exhaustive | 360 | 32 ms | 122 ms | 1,535 ms | 1 ms | 16 ms | 1,706 ms |

## Duration Summary

| Profile | Algorithm | SL | Stage | Cone length | Min | Max | Mean | Std dev | Samples |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| webgl2 | bidirectional | 32 | pipelinePrepareMs | 2,000,000 | 36 ms | 857 ms | 616 ms | 316.901 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 2,000,000 | 117 ms | 219 ms | 152.8 ms | 39.882 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 2,000,000 | 1,483 ms | 1,671 ms | 1,597 ms | 67.115 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 2,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 2,000,000 | 15 ms | 19 ms | 17 ms | 1.414 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 2,000,000 | 1,741 ms | 2,743 ms | 2,383 ms | 387.943 ms | 5 |
| webgl2 | bidirectional | 50 | pipelinePrepareMs | 2,000,000 | 33 ms | 871 ms | 210.4 ms | 330.476 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 2,000,000 | 127 ms | 164 ms | 135.8 ms | 14.162 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 2,000,000 | 1,536 ms | 1,619 ms | 1,575.8 ms | 29.205 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 2,000,000 | 12 ms | 16 ms | 14.6 ms | 1.356 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 2,000,000 | 1,719 ms | 2,666 ms | 1,936.6 ms | 365.355 ms | 5 |
| webgl2 | bidirectional | 180 | pipelinePrepareMs | 2,000,000 | 32 ms | 64 ms | 39.6 ms | 12.241 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 2,000,000 | 125 ms | 149 ms | 132.2 ms | 8.635 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 2,000,000 | 1,517 ms | 1,640 ms | 1,600.6 ms | 43.205 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 2,000,000 | 14 ms | 17 ms | 15.8 ms | 0.98 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 2,000,000 | 1,692 ms | 1,840 ms | 1,788.2 ms | 50.807 ms | 5 |
| webgl2 | exhaustive | 360 | pipelinePrepareMs | 2,000,000 | 30 ms | 73 ms | 48 ms | 19.256 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 2,000,000 | 118 ms | 132 ms | 124.2 ms | 4.578 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 2,000,000 | 1,520 ms | 1,679 ms | 1,599.8 ms | 58.779 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 2,000,000 | 15 ms | 19 ms | 16.8 ms | 1.327 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 2,000,000 | 1,687 ms | 1,853 ms | 1,788.8 ms | 57.126 ms | 5 |
| webgl2 | bidirectional | 32 | pipelinePrepareMs | 4,000,000 | 33 ms | 844 ms | 675 ms | 321.031 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 4,000,000 | 144 ms | 207 ms | 184.2 ms | 22.176 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 4,000,000 | 1,496 ms | 1,679 ms | 1,603.4 ms | 63.026 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 4,000,000 | 0 ms | 1 ms | 0.4 ms | 0.49 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 4,000,000 | 15 ms | 18 ms | 16.4 ms | 1.02 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 4,000,000 | 1,724 ms | 2,701 ms | 2,479.4 ms | 378.243 ms | 5 |
| webgl2 | bidirectional | 50 | pipelinePrepareMs | 4,000,000 | 33 ms | 67 ms | 43.8 ms | 12.608 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 4,000,000 | 121 ms | 139 ms | 128 ms | 8.198 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 4,000,000 | 1,495 ms | 1,684 ms | 1,590 ms | 70.043 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 4,000,000 | 16 ms | 18 ms | 16.8 ms | 0.748 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 4,000,000 | 1,671 ms | 1,908 ms | 1,778.6 ms | 81.811 ms | 5 |
| webgl2 | bidirectional | 180 | pipelinePrepareMs | 4,000,000 | 29 ms | 35 ms | 32.8 ms | 2.135 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 4,000,000 | 116 ms | 138 ms | 127.6 ms | 7.71 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 4,000,000 | 1,560 ms | 1,675 ms | 1,610.2 ms | 42.244 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 4,000,000 | 16 ms | 22 ms | 18.4 ms | 2.332 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 4,000,000 | 1,746 ms | 1,867 ms | 1,789 ms | 45.215 ms | 5 |
| webgl2 | exhaustive | 360 | pipelinePrepareMs | 4,000,000 | 29 ms | 831 ms | 202.2 ms | 314.712 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 4,000,000 | 119 ms | 142 ms | 128 ms | 8.198 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 4,000,000 | 1,541 ms | 1,666 ms | 1,607.2 ms | 43.301 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 4,000,000 | 12 ms | 16 ms | 15 ms | 1.549 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 4,000,000 | 1,747 ms | 2,636 ms | 1,952.4 ms | 343.159 ms | 5 |
| webgl2 | bidirectional | 32 | pipelinePrepareMs | 7,000,000 | 831 ms | 842 ms | 836 ms | 4 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 7,000,000 | 132 ms | 205 ms | 183 ms | 26.442 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 7,000,000 | 1,497 ms | 1,701 ms | 1,579.6 ms | 87.305 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 7,000,000 | 16 ms | 17 ms | 16.4 ms | 0.49 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 7,000,000 | 2,550 ms | 2,736 ms | 2,615 ms | 72.589 ms | 5 |
| webgl2 | bidirectional | 50 | pipelinePrepareMs | 7,000,000 | 30 ms | 66 ms | 40.2 ms | 13.09 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 7,000,000 | 117 ms | 150 ms | 128 ms | 11.541 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 7,000,000 | 1,531 ms | 1,703 ms | 1,628.6 ms | 57.698 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 7,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 7,000,000 | 16 ms | 17 ms | 16.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 7,000,000 | 1,705 ms | 1,903 ms | 1,813.2 ms | 65.012 ms | 5 |
| webgl2 | bidirectional | 180 | pipelinePrepareMs | 7,000,000 | 30 ms | 67 ms | 39.4 ms | 14.094 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 7,000,000 | 124 ms | 128 ms | 126.4 ms | 1.356 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 7,000,000 | 1,538 ms | 1,655 ms | 1,587.4 ms | 46.241 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 7,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 7,000,000 | 16 ms | 22 ms | 18 ms | 2.098 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 7,000,000 | 1,716 ms | 1,830 ms | 1,771.4 ms | 45.412 ms | 5 |
| webgl2 | exhaustive | 360 | pipelinePrepareMs | 7,000,000 | 32 ms | 99 ms | 53.6 ms | 26.081 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 7,000,000 | 121 ms | 136 ms | 127.8 ms | 5.913 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 7,000,000 | 1,470 ms | 1,644 ms | 1,584.2 ms | 69.935 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 7,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 7,000,000 | 16 ms | 17 ms | 16.2 ms | 0.4 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 7,000,000 | 1,674 ms | 1,892 ms | 1,782 ms | 80.548 ms | 5 |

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
