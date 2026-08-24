struct PairwiseEntry {
	azimuth_bits: u32,
	distance_radians: f32,
};

struct PhaseUniforms {
	values: vec4<u32>,
};

@group(0) @binding(0) var<storage, read> uniforms: PhaseUniforms;
@group(0) @binding(1) var<storage, read> pairwise_table: array<PairwiseEntry>;
@group(0) @binding(2) var<storage, read> edge_pair_indexes: array<u32>;
@group(0) @binding(3) var<storage, read> mode_dense_indexes: array<u32>;
@group(0) @binding(4) var<storage, read> mode_alpha_table: array<f32>;
@group(0) @binding(5) var<storage, read> years: array<u32>;
@group(0) @binding(6) var<storage, read> records: array<u32>;
@group(0) @binding(7) var<storage, read_write> phase_values: array<vec2<f32>>;

const PI: f32 = 3.141592653589793;
const CELLS_PER_DEGREE: f32 = 100.0;
const DEGREES_PER_CELL: f32 = 0.01;
const RAD_PER_DEG: f32 = 0.017453292519943295;

fn azimuth_bits_to_radians(azimuth_bits: u32) -> f32 {
	let degrees = (f32(azimuth_bits) / 36000.0) * 360.0;
	return degrees * RAD_PER_DEG;
}

fn unpack_year_begin(packed: u32) -> u32 {
	return packed & 0xffffu;
}

fn unpack_year_end(packed: u32) -> u32 {
	return (packed >> 16u) & 0xffffu;
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let year_count = uniforms.values.x;
	let total_edges = uniforms.values.y;
	let dense_mode_count = uniforms.values.z;
	let terrestrial_mode_bits = uniforms.values.w;

	let global_index = global_id.x;
	let total = year_count * total_edges;
	if (global_index >= total) {
		return;
	}

	let year_index = global_index / total_edges;
	let edge_index = global_index % total_edges;

	let year = years[year_index];
	let years_packed = records[edge_index * 3u + 2u];
	let year_begin = years_packed & 0xffffu;
	let year_end = (years_packed >> 16u) & 0xffffu;

	if (year < year_begin || year > year_end) {
		phase_values[global_index] = vec2<f32>(0.0, -1.0);
		return;
	}

	// Read azimuthBits from pairwise table (pre-computed for ALL city pairs)
	let pair = edge_pair_indexes[edge_index];
	let azimuth_bits = pairwise_table[pair].azimuth_bits;
	let azimuth_radians = azimuth_bits_to_radians(azimuth_bits);

	let dense_mode_index = mode_dense_indexes[edge_index];
	let terrestrial_mode_bits = uniforms.values.w;
	if (((terrestrial_mode_bits >> dense_mode_index) & 1u) == 0u) {
		phase_values[global_index] = vec2<f32>(0.0, -1.0);
		return;
	}

	let alpha = mode_alpha_table[year_index * dense_mode_count + dense_mode_index];

	phase_values[global_index] = vec2<f32>(azimuth_radians, alpha);
}

// Legacy entry point for backward compatibility (reads azimuth from records buffer)
@compute @workgroup_size(64, 1, 1)
fn main_legacy(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let year_count = uniforms.values.x;
	let total_edges = uniforms.values.y;
	let dense_mode_count = uniforms.values.z;
	let terrestrial_mode_bits = uniforms.values.w;

	let global_index = global_id.x;
	let total = year_count * total_edges;
	if (global_index >= total) {
		return;
	}

	let year_index = global_index / total_edges;
	let edge_index = global_index % total_edges;

	let year = years[year_index];
	let years_packed = records[edge_index * 4u + 2u];
	let year_begin = years_packed & 0xffffu;
	let year_end = (years_packed >> 16u) & 0xffffu;

	if (year < year_begin || year > year_end) {
		phase_values[global_index] = vec2<f32>(0.0, -1.0);
		return;
	}

	let azimuth_bits = records[edge_index * 4u + 1u];
	let azimuth_radians = azimuth_bits_to_radians(azimuth_bits);
	let dense_mode_index = mode_dense_indexes[edge_index];
	let terrestrial_mode_bits_val = uniforms.values.w;
	if (((terrestrial_mode_bits_val >> dense_mode_index) & 1u) == 0u) {
		phase_values[global_index] = vec2<f32>(0.0, -1.0);
		return;
	}
	let alpha = mode_alpha_table[year_index * dense_mode_count + dense_mode_index];

	phase_values[global_index] = vec2<f32>(azimuth_radians, alpha);
}