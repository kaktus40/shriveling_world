struct CountryProjectionUniforms {
        projection: vec4<f32>, // start, end, percent, 0
        projection_settings_start_a: vec4<f32>, // refLon, refLat, refHeight, standardParallel1
        projection_settings_start_b: vec4<f32>, // standardParallel2, zCoeff, 0, 0
        projection_settings_end_a: vec4<f32>, // refLon, refLat, refHeight, standardParallel1
        projection_settings_end_b: vec4<f32>, // standardParallel2, zCoeff, 0, 0
        extrusion_settings: vec4<f32>, // x: mixFactor, y: zCoeff
}

// Input: array of vec4<f32> [lon, lat, height, 0]
@group(0) @binding(0) var<storage, read> input_vertices: array<vec4<f32>>; 
@group(0) @binding(1) var<uniform> uniforms: CountryProjectionUniforms;
// Output: array of vec4<f32> [projected.x, projected.y, projected.z, 1.0]
@group(0) @binding(2) var<storage, read_write> output_vertices: array<vec4<f32>>;

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let index = global_id.x;
    if (index >= arrayLength(&input_vertices)) { return; }

    let input = input_vertices[index];
    let height = input.z * uniforms.extrusion_settings.x; 

    let projected = project_display_from_ecef(
        vec3<f32>(input.xy, height),
        1.0, // globeRadius placeholder
        6371e3, // earthRadius
        uniforms.projection_settings_start_a.xyz,
        uniforms.projection_settings_start_a.w,
        uniforms.projection_settings_start_b.x,
        uniforms.projection_settings_start_b.y,
        uniforms.projection_settings_end_a.xyz,
        uniforms.projection_settings_end_a.w,
        uniforms.projection_settings_end_b.x,
        uniforms.projection_settings_end_b.y,
        i32(uniforms.projection.x),
        i32(uniforms.projection.y),
        uniforms.projection.z,
    );
    
    output_vertices[index] = vec4<f32>(projected, 1.0);
}
