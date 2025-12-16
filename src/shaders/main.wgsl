// ... existing code ...
struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) world_pos: vec3<f32>,
    @location(3) @interpolate(flat) voxel_id: u32,
};

// --- BINDINGS ---
@group(0) @binding(0) var<uniform> camera: CameraUniforms;
// ... existing code ...

