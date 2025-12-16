// ... existing code ...
struct DrawIndirectArgs {
    vertex_count: u32,
    instance_count: atomic<u32>,
    first_vertex: u32,
    first_instance: u32,
};

// --- BINDINGS ---

// Group 0: Common
@group(0) @binding(0) var<uniform> camera: CameraUniforms;

// Group 1: Render Bindings
@group(1) @binding(0) var mySampler: sampler;
@group(1) @binding(1) var myTexture: texture_2d<f32>;
@group(1) @binding(2) var<storage, read> instances_read: InstanceBuffer;
// Binding 3 is shared conceptually (Voxels). In Render, it's read-only.
@group(1) @binding(3) var<storage, read> voxels_render: VoxelData;

// Group 1: Compute Bindings (Shifted? No, we use separate BindGroups in JS but same Layout slots if possible)
// But here in WGSL we can declare them as separate sets if we use different entry points, 
// OR we can alias them if we are careful. 
// However, WGSL doesn't support conditional bindings easily.
// Let's redefine for Compute Scope implicitly by using a different variable name but same binding 
// IF they were in different groups. But they are both Group 1.
// Since we use different Pipelines with different layouts in JS, this is fine, 
// BUT in a single WGSL file, we must avoid collision if they are both valid.
// Actually, 'voxels' binding 3 is consistent!
// Compute uses: binding 3 (voxels), binding 4 (instances_rw), binding 5 (indirect).
// Render uses: binding 0,1,2,3.
// So binding 3 is Voxels in BOTH. Perfect.
// We just need to handle the 'read' vs 'read_write' distinct var?
// No, 'voxels' is read-only in BOTH.
// So we can use one variable 'voxels' for both!
// Removing 'voxels_render' and 'voxels' duplicate.

// Unified Voxel Binding
@group(1) @binding(3) var<storage, read> voxels: VoxelData;

// Compute-Specific Bindings (Not present in Render Layout)
@group(1) @binding(4) var<storage, read_write> instances_rw: InstanceBuffer;
@group(1) @binding(5) var<storage, read_write> draw_args: DrawIndirectArgs;

// --- CONSTANTS ---
// World dimensions must match JS side
const WORLD_SIZE_X: u32 = 384u;
const WORLD_SIZE_Y: u32 = 128u;
const WORLD_SIZE_Z: u32 = 384u;
// Max instances to prevent buffer overflow
const MAX_INSTANCES: u32 = 2000000u;

const TEXTURE_GRASS: u32 = 1u;
// ... existing code ...
@compute @workgroup_size(8, 8, 4)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
    let x = id.x;
    let y = id.y;
    let z = id.z;

    if (x >= WORLD_SIZE_X || y >= WORLD_SIZE_Y || z >= WORLD_SIZE_Z) { return; }

    // Frustum Culling / Chunk Culling Simulation
// ... existing code ...
    if (mask == 0u) { return; } // Completely occluded

    // Atomic add to get index
    let index = atomicAdd(&draw_args.instance_count, 1u);
    
    // Safety Clamp
    if (index >= MAX_INSTANCES) { return; }

    instances_rw.instances[index].position = vec3<f32>(f32(x), f32(y), f32(z));
    instances_rw.instances[index].type_id = voxel_type;
    instances_rw.instances[index].face_mask = mask;
}

// --- RAYCASTING (SHADOWS) ---

fn cast_ray_shadow(origin: vec3<f32>, direction: vec3<f32>, max_dist: f32) -> f32 {
    // Voxel Traversal (DDA)
    // Ray start
    var p = origin;
    
    // Current voxel
    var cx = floor(p.x);
    var cy = floor(p.y);
    var cz = floor(p.z);
    
    // Direction sign
    let stepX = sign(direction.x);
    let stepY = sign(direction.y);
    let stepZ = sign(direction.z);
    
    // Delta T
    let tDeltaX = select(1e30, abs(1.0 / direction.x), direction.x != 0.0);
    let tDeltaY = select(1e30, abs(1.0 / direction.y), direction.y != 0.0);
    let tDeltaZ = select(1e30, abs(1.0 / direction.z), direction.z != 0.0);
    
    // Initial T (distance to first boundary)
    var tMaxX: f32;
    var tMaxY: f32;
    var tMaxZ: f32;
    
    if (stepX > 0.0) { tMaxX = (cx + 1.0 - p.x) * tDeltaX; } else { tMaxX = (p.x - cx) * tDeltaX; }
    if (stepY > 0.0) { tMaxY = (cy + 1.0 - p.y) * tDeltaY; } else { tMaxY = (p.y - cy) * tDeltaY; }
    if (stepZ > 0.0) { tMaxZ = (cz + 1.0 - p.z) * tDeltaZ; } else { tMaxZ = (p.z - cz) * tDeltaZ; }

    var dist = 0.0;
    
    // Hard Limit steps to avoid TDR
    for(var i: i32 = 0; i < 200; i++) {
        // Check Voxel
        // Boundary check
        if (cx >= 0.0 && cx < f32(WORLD_SIZE_X) &&
            cy >= 0.0 && cy < f32(WORLD_SIZE_Y) &&
            cz >= 0.0 && cz < f32(WORLD_SIZE_Z)) {
            
            let vx = u32(cx);
            let vy = u32(cy);
            let vz = u32(cz);
            
            let voxel = get_voxel(vx, vy, vz);
            if (voxel != 0u) {
                return 0.0; // In Shadow (Hit something)
            }
        }
        
        // Move forward
        if (tMaxX < tMaxY) {
            if (tMaxX < tMaxZ) {
                cx += stepX;
                dist = tMaxX;
                tMaxX += tDeltaX;
            } else {
                cz += stepZ;
                dist = tMaxZ;
                tMaxZ += tDeltaZ;
            }
        } else {
            if (tMaxY < tMaxZ) {
                cy += stepY;
                dist = tMaxY;
                tMaxY += tDeltaY;
            } else {
                cz += stepZ;
                dist = tMaxZ;
                tMaxZ += tDeltaZ;
            }
        }
        
        if (dist > max_dist) { break; }
    }
    
    return 1.0; // Lit
}

// --- VERTEX SHADER ---
// ... existing code ...
@fragment
fn fragmentMain(in: VertexOutput) -> @location(0) vec4<f32> {
    // Atlas Logic: 2x2 grid
// ... existing code ...
    let tiled_uv = fract(in.uv) * 0.5 + uv_offset;
    
    var color = textureSample(myTexture, mySampler, tiled_uv);
    
    // Basic Lighting
    let sun_vec = normalize(camera.sun_dir);
    //let light_dir = normalize(vec3<f32>(0.5, 0.8, 0.3)); // Replaced with uniform
    let light_dir = sun_vec;
    
    let ambient = 0.2;
    let diff = max(dot(in.normal, light_dir), 0.0);
    
    // --- RAYTRACED SHADOWS ---
    var shadow = 1.0;
    if (diff > 0.0) {
        // Offset origin slightly along normal to prevent self-intersection
        let shadow_origin = in.world_pos + in.normal * 0.01;
        // Raycast
        shadow = cast_ray_shadow(shadow_origin, light_dir, 60.0); // 60 block trace limit
    }
    
    // Fake Ambient Occlusion (corner darkening)
// ... existing code ...
    let local_uv = fract(in.uv);
    let dist = distance(local_uv, vec2<f32>(0.5));
    let ao = 1.0 - (dist * dist * 0.5);

    let final_light = (ambient + diff * shadow) * ao;
    
    // Distance fog
    let dist_cam = distance(in.world_pos, camera.camera_pos.xyz);
    let fog_start = 100.0;
    let fog_end = 600.0; // Increased fog distance
    let fog_factor = clamp((dist_cam - fog_start) / (fog_end - fog_start), 0.0, 1.0);
    
    // Calculate Atmospheric Fog Color
// ... existing code ...

