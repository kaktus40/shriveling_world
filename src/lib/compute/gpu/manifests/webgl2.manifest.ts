export const WGL2_CONTRACTS = {
  TPAYS_RAY_CAST: {
    city_data_unit: 0,
    contour_meta_unit: 1,
    contour_nvectors_unit: 2,
  },
  STATIC_TOWN: {
    city_lon_lat_unit: 0,
  },
  PAIRWISE_TABLE: {
    city_lon_lat_unit: 0,
  },
  RAW_CONES: {
    city_matrices_unit: 0,
    city_links_unit: 1,
    city_link_ranges_unit: 2,
  },
  CONE_INTERSECTIONS: {
    city_matrices_unit: 0,
    raw_rim_ecef_unit: 1,
    overlap_candidates_unit: 2,
    overlap_candidate_counts_unit: 3,
  },
  FINAL_CONES: {
    city_matrices_unit: 0,
    fused_cones_unit: 1,
  },
  FINAL_CURVES: {
    curve_controls_unit: 0,
    speed_ratio_unit: 1,
  },
  FINAL_COUNTRIES: {
    input_vertices_unit: 0,
  },
  NEIGHBOR_EXTRACTION: {
    pair_table_unit: 0,
  },
  ATLAS_EXTRACTION: {
    pair_table_unit: 0,
    edge_pair_indexes_unit: 1,
  },
  EDGE_ALPHA_PHASE: {
    records_unit: 0,
    mode_dense_indexes_unit: 1,
    years_unit: 2,
    mode_alpha_table_unit: 3,
  },
  EDGE_ALPHA_PHASE_FUSED: {
    records_unit: 0,
    mode_dense_indexes_unit: 1,
    years_unit: 2,
    mode_alpha_table_unit: 3,
    pairwise_table_unit: 4,
    edge_pair_indexes_unit: 5,
  },
  CURVE_CONTROL_POINTS: {
    city_matrices_unit: 0,
  },
} as const;
