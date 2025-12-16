// ... existing code ...
@group(0) @binding(0) var<uniform> camera: CameraUniforms;
@group(0) @binding(1) var<storage, read> voxels: array<u32>;
@group(0) @binding(2) var<storage, read_write> instances_write: Instances;
@group(0) @binding(3) var<storage, read_write> indirect: IndirectArgs;
@group(0) @binding(4) var mySampler: sampler;
@group(0) @binding(5) var myTexture: texture_2d<f32>;
@group(0) @binding(6) var<storage, read> instances_read: Instances;

// --- COMPUTE SHADER ---

fn get_voxel(x: u32, y: u32, z: u32) -> u32 {
// ... existing code ...
@compute @workgroup_size(8, 8, 4)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec3<u32>(camera.world_size.xyz);
    if (id.x >= size.x || id.y >= size.y || id.z >= size.z) {
        return;
    }

    let type_id = get_voxel(id.x, id.y, id.z);
    if (type_id == 0u) {
        return;
    }

    // Check 6 neighbors
    // Top (Y+1), Bottom (Y-1), Left (X-1), Right (X+1), Front (Z+1), Back (Z-1)
    
    // Y+1
    if (!is_solid(id.x, id.y + 1u, id.z)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances_write.data[idx] = Instance(vec3<f32>(id), 0u, type_id);
    }
    // Y-1
    if (id.y > 0u && !is_solid(id.x, id.y - 1u, id.z)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances_write.data[idx] = Instance(vec3<f32>(id), 1u, type_id);
    } else if (id.y == 0u) { // Bottom of world
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances_write.data[idx] = Instance(vec3<f32>(id), 1u, type_id);
    }
    // X-1
    if (id.x > 0u && !is_solid(id.x - 1u, id.y, id.z)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances_write.data[idx] = Instance(vec3<f32>(id), 2u, type_id);
    } else if (id.x == 0u) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances_write.data[idx] = Instance(vec3<f32>(id), 2u, type_id);
    }
    // X+1
    if (!is_solid(id.x + 1u, id.y, id.z)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances_write.data[idx] = Instance(vec3<f32>(id), 3u, type_id);
    }
    // Z-1
    if (id.z > 0u && !is_solid(id.x, id.y, id.z - 1u)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances_write.data[idx] = Instance(vec3<f32>(id), 5u, type_id);
    } else if (id.z == 0u) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances_write.data[idx] = Instance(vec3<f32>(id), 5u, type_id);
    }
    // Z+1
    if (!is_solid(id.x, id.y, id.z + 1u)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances_write.data[idx] = Instance(vec3<f32>(id), 4u, type_id);
    }
}

// --- VERTEX SHADER ---

struct VertexOutput {
// ... existing code ...
@vertex
fn vertexMain(
    @builtin(vertex_index) v_idx: u32,
    @builtin(instance_index) i_idx: u32
) -> VertexOutput {
    let instance = instances_read.data[i_idx];
    let pos = instance.position;
    let face = instance.face_id;
// ... existing code ...
fn raycast_shadow(origin: vec3<f32>, dir: vec3<f32>) -> f32 {
    let max_dist = 400.0; // Shadow distance
    let size = vec3<f32>(camera.world_size.xyz);
    
    // Step out of the surface slightly
// ... existing code ...

