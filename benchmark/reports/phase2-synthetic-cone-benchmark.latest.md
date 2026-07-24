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

| Year | Cone length | Profile | Algorithm | SL | Alpha | Raw cones | Intersections | Final cones | Total |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2000 | 2,000,000 | webgl2 | bidirectional | 32 | 84 ms | 847 ms | 1 ms | 11 ms | 943 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 50 | 68 ms | 850 ms | 0 ms | 11 ms | 929 ms |
| 2000 | 2,000,000 | webgl2 | bidirectional | 180 | 55 ms | 842 ms | 0 ms | 10 ms | 907 ms |
| 2000 | 2,000,000 | webgl2 | exhaustive | 360 | 62 ms | 888 ms | 0 ms | 10 ms | 960 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 32 | 74 ms | 863 ms | 0 ms | 10 ms | 947 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 50 | 60 ms | 881 ms | 0 ms | 9 ms | 950 ms |
| 2000 | 4,000,000 | webgl2 | bidirectional | 180 | 52 ms | 878 ms | 0 ms | 10 ms | 940 ms |
| 2000 | 4,000,000 | webgl2 | exhaustive | 360 | 54 ms | 794 ms | 0 ms | 10 ms | 858 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 32 | 51 ms | 798 ms | 0 ms | 10 ms | 859 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 50 | 55 ms | 814 ms | 0 ms | 10 ms | 879 ms |
| 2000 | 7,000,000 | webgl2 | bidirectional | 180 | 51 ms | 824 ms | 0 ms | 10 ms | 885 ms |
| 2000 | 7,000,000 | webgl2 | exhaustive | 360 | 53 ms | 817 ms | 0 ms | 10 ms | 880 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 32 | 60 ms | 813 ms | 0 ms | 10 ms | 883 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 50 | 55 ms | 799 ms | 0 ms | 10 ms | 864 ms |
| 2004 | 2,000,000 | webgl2 | bidirectional | 180 | 56 ms | 792 ms | 0 ms | 13 ms | 861 ms |
| 2004 | 2,000,000 | webgl2 | exhaustive | 360 | 55 ms | 810 ms | 0 ms | 10 ms | 875 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 32 | 48 ms | 826 ms | 0 ms | 11 ms | 885 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 50 | 55 ms | 817 ms | 0 ms | 9 ms | 881 ms |
| 2004 | 4,000,000 | webgl2 | bidirectional | 180 | 57 ms | 805 ms | 0 ms | 10 ms | 872 ms |
| 2004 | 4,000,000 | webgl2 | exhaustive | 360 | 54 ms | 822 ms | 0 ms | 10 ms | 886 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 32 | 56 ms | 803 ms | 0 ms | 11 ms | 870 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 50 | 58 ms | 826 ms | 0 ms | 10 ms | 894 ms |
| 2004 | 7,000,000 | webgl2 | bidirectional | 180 | 56 ms | 796 ms | 0 ms | 10 ms | 862 ms |
| 2004 | 7,000,000 | webgl2 | exhaustive | 360 | 66 ms | 830 ms | 0 ms | 11 ms | 907 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 32 | 64 ms | 835 ms | 0 ms | 11 ms | 910 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 50 | 48 ms | 832 ms | 0 ms | 10 ms | 890 ms |
| 2008 | 2,000,000 | webgl2 | bidirectional | 180 | 72 ms | 845 ms | 0 ms | 10 ms | 927 ms |
| 2008 | 2,000,000 | webgl2 | exhaustive | 360 | 67 ms | 822 ms | 0 ms | 12 ms | 901 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 32 | 124 ms | 821 ms | 0 ms | 10 ms | 955 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 50 | 58 ms | 802 ms | 0 ms | 10 ms | 870 ms |
| 2008 | 4,000,000 | webgl2 | bidirectional | 180 | 56 ms | 791 ms | 0 ms | 9 ms | 856 ms |
| 2008 | 4,000,000 | webgl2 | exhaustive | 360 | 58 ms | 805 ms | 0 ms | 10 ms | 873 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 32 | 59 ms | 797 ms | 0 ms | 10 ms | 866 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 50 | 68 ms | 840 ms | 0 ms | 12 ms | 920 ms |
| 2008 | 7,000,000 | webgl2 | bidirectional | 180 | 64 ms | 823 ms | 0 ms | 10 ms | 897 ms |
| 2008 | 7,000,000 | webgl2 | exhaustive | 360 | 55 ms | 807 ms | 0 ms | 10 ms | 872 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 32 | 116 ms | 800 ms | 0 ms | 11 ms | 927 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 50 | 59 ms | 829 ms | 0 ms | 10 ms | 898 ms |
| 2012 | 2,000,000 | webgl2 | bidirectional | 180 | 58 ms | 815 ms | 0 ms | 11 ms | 884 ms |
| 2012 | 2,000,000 | webgl2 | exhaustive | 360 | 53 ms | 794 ms | 0 ms | 10 ms | 857 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 32 | 54 ms | 795 ms | 0 ms | 9 ms | 858 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 50 | 69 ms | 825 ms | 0 ms | 10 ms | 904 ms |
| 2012 | 4,000,000 | webgl2 | bidirectional | 180 | 58 ms | 814 ms | 0 ms | 10 ms | 882 ms |
| 2012 | 4,000,000 | webgl2 | exhaustive | 360 | 60 ms | 805 ms | 0 ms | 9 ms | 874 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 32 | 117 ms | 795 ms | 0 ms | 9 ms | 921 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 50 | 52 ms | 833 ms | 0 ms | 10 ms | 895 ms |
| 2012 | 7,000,000 | webgl2 | bidirectional | 180 | 74 ms | 799 ms | 0 ms | 10 ms | 883 ms |
| 2012 | 7,000,000 | webgl2 | exhaustive | 360 | 52 ms | 797 ms | 0 ms | 9 ms | 858 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 32 | 131 ms | 828 ms | 0 ms | 9 ms | 968 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 50 | 66 ms | 851 ms | 0 ms | 9 ms | 926 ms |
| 2016 | 2,000,000 | webgl2 | bidirectional | 180 | 53 ms | 831 ms | 0 ms | 10 ms | 894 ms |
| 2016 | 2,000,000 | webgl2 | exhaustive | 360 | 63 ms | 812 ms | 0 ms | 10 ms | 885 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 32 | 129 ms | 851 ms | 0 ms | 10 ms | 990 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 50 | 53 ms | 795 ms | 0 ms | 10 ms | 858 ms |
| 2016 | 4,000,000 | webgl2 | bidirectional | 180 | 64 ms | 812 ms | 0 ms | 10 ms | 886 ms |
| 2016 | 4,000,000 | webgl2 | exhaustive | 360 | 54 ms | 815 ms | 0 ms | 10 ms | 879 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 32 | 126 ms | 806 ms | 0 ms | 10 ms | 942 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 50 | 60 ms | 831 ms | 0 ms | 11 ms | 902 ms |
| 2016 | 7,000,000 | webgl2 | bidirectional | 180 | 53 ms | 830 ms | 0 ms | 10 ms | 893 ms |
| 2016 | 7,000,000 | webgl2 | exhaustive | 360 | 54 ms | 813 ms | 0 ms | 10 ms | 877 ms |

## Duration Summary

| Profile | Algorithm | SL | Stage | Cone length | Min | Max | Mean | Std dev | Samples |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 2,000,000 | 60 ms | 131 ms | 91 ms | 28.157 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 2,000,000 | 800 ms | 847 ms | 824.6 ms | 16.5 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 2,000,000 | 0 ms | 1 ms | 0.2 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 2,000,000 | 9 ms | 11 ms | 10.4 ms | 0.8 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 2,000,000 | 883 ms | 968 ms | 926.2 ms | 28.84 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 2,000,000 | 48 ms | 68 ms | 59.2 ms | 7.305 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 2,000,000 | 799 ms | 851 ms | 832.2 ms | 18.883 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 2,000,000 | 9 ms | 11 ms | 10 ms | 0.632 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 2,000,000 | 864 ms | 929 ms | 901.4 ms | 24.113 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 2,000,000 | 53 ms | 72 ms | 58.8 ms | 6.794 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 2,000,000 | 792 ms | 845 ms | 825 ms | 19.565 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 2,000,000 | 10 ms | 13 ms | 10.8 ms | 1.166 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 2,000,000 | 861 ms | 927 ms | 894.6 ms | 22.114 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 2,000,000 | 53 ms | 67 ms | 60 ms | 5.215 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 2,000,000 | 794 ms | 888 ms | 825.2 ms | 32.658 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 2,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 2,000,000 | 10 ms | 12 ms | 10.4 ms | 0.8 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 2,000,000 | 857 ms | 960 ms | 895.6 ms | 35.223 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 4,000,000 | 48 ms | 129 ms | 85.8 ms | 34.365 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 4,000,000 | 795 ms | 863 ms | 831.2 ms | 23.853 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 4,000,000 | 9 ms | 11 ms | 10 ms | 0.632 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 4,000,000 | 858 ms | 990 ms | 927 ms | 48.328 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 4,000,000 | 53 ms | 69 ms | 59 ms | 5.55 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 4,000,000 | 795 ms | 881 ms | 824 ms | 30.411 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 4,000,000 | 9 ms | 10 ms | 9.6 ms | 0.49 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 4,000,000 | 858 ms | 950 ms | 892.6 ms | 32.457 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 4,000,000 | 52 ms | 64 ms | 57.4 ms | 3.878 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 4,000,000 | 791 ms | 878 ms | 820 ms | 30.1 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 4,000,000 | 9 ms | 10 ms | 9.8 ms | 0.4 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 4,000,000 | 856 ms | 940 ms | 887.2 ms | 28.358 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 4,000,000 | 54 ms | 60 ms | 56 ms | 2.53 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 4,000,000 | 794 ms | 822 ms | 808.2 ms | 9.579 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 4,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 4,000,000 | 9 ms | 10 ms | 9.8 ms | 0.4 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 4,000,000 | 858 ms | 886 ms | 874 ms | 9.23 ms | 5 |
| webgl2 | bidirectional | 32 | alphaPrecomputeMs | 7,000,000 | 51 ms | 126 ms | 81.8 ms | 32.64 ms | 5 |
| webgl2 | bidirectional | 32 | rawConesMs | 7,000,000 | 795 ms | 806 ms | 799.8 ms | 4.069 ms | 5 |
| webgl2 | bidirectional | 32 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 32 | finalConesMs | 7,000,000 | 9 ms | 11 ms | 10 ms | 0.632 ms | 5 |
| webgl2 | bidirectional | 32 | totalMs | 7,000,000 | 859 ms | 942 ms | 891.6 ms | 33.434 ms | 5 |
| webgl2 | bidirectional | 50 | alphaPrecomputeMs | 7,000,000 | 52 ms | 68 ms | 58.6 ms | 5.426 ms | 5 |
| webgl2 | bidirectional | 50 | rawConesMs | 7,000,000 | 814 ms | 840 ms | 828.8 ms | 8.658 ms | 5 |
| webgl2 | bidirectional | 50 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 50 | finalConesMs | 7,000,000 | 10 ms | 12 ms | 10.6 ms | 0.8 ms | 5 |
| webgl2 | bidirectional | 50 | totalMs | 7,000,000 | 879 ms | 920 ms | 898 ms | 13.312 ms | 5 |
| webgl2 | bidirectional | 180 | alphaPrecomputeMs | 7,000,000 | 51 ms | 74 ms | 59.6 ms | 8.452 ms | 5 |
| webgl2 | bidirectional | 180 | rawConesMs | 7,000,000 | 796 ms | 830 ms | 814.4 ms | 14.037 ms | 5 |
| webgl2 | bidirectional | 180 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | finalConesMs | 7,000,000 | 10 ms | 10 ms | 10 ms | 0 ms | 5 |
| webgl2 | bidirectional | 180 | totalMs | 7,000,000 | 862 ms | 897 ms | 884 ms | 12.133 ms | 5 |
| webgl2 | exhaustive | 360 | alphaPrecomputeMs | 7,000,000 | 52 ms | 66 ms | 56 ms | 5.099 ms | 5 |
| webgl2 | exhaustive | 360 | rawConesMs | 7,000,000 | 797 ms | 830 ms | 812.8 ms | 10.925 ms | 5 |
| webgl2 | exhaustive | 360 | intersectionsMs | 7,000,000 | 0 ms | 0 ms | 0 ms | 0 ms | 5 |
| webgl2 | exhaustive | 360 | finalConesMs | 7,000,000 | 9 ms | 11 ms | 10 ms | 0.632 ms | 5 |
| webgl2 | exhaustive | 360 | totalMs | 7,000,000 | 858 ms | 907 ms | 878.8 ms | 15.992 ms | 5 |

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
