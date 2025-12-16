struct CameraUniforms {
    view_proj: mat4x4<f32>,
    position: vec4<f32>,
    sun_dir: vec4<f32>,
    world_size: vec4<f32>,
};

struct Instance {
    position: vec3<f32>,
    face_id: u32, // 0=top, 1=bottom, 2=left, 3=right, 4=front, 5=back
    voxel_type: u32,
};

struct Instances {
    data: array<Instance>,
};

struct IndirectArgs {
    vertex_count: u32,
    instance_count: atomic<u32>,
    first_vertex: u32,
    first_instance: u32,
};

@group(0) @binding(0) var<uniform> camera: CameraUniforms;
@group(0) @binding(1) var<storage, read> voxels: array<u32>;
@group(0) @binding(2) var<storage, read_write> instances: Instances;
@group(0) @binding(3) var<storage, read_write> indirect: IndirectArgs;
@group(0) @binding(4) var mySampler: sampler;
@group(0) @binding(5) var myTexture: texture_2d<f32>;

// --- COMPUTE SHADER ---

fn get_voxel(x: u32, y: u32, z: u32) -> u32 {
    let size = vec3<u32>(camera.world_size.xyz);
    if (x >= size.x || y >= size.y || z >= size.z) {
        return 0u;
    }
    return voxels[x + y * size.x + z * size.x * size.y];
}

fn is_solid(x: u32, y: u32, z: u32) -> bool {
    return get_voxel(x, y, z) != 0u;
}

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
        instances.data[idx] = Instance(vec3<f32>(id), 0u, type_id);
    }
    // Y-1
    if (id.y > 0u && !is_solid(id.x, id.y - 1u, id.z)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances.data[idx] = Instance(vec3<f32>(id), 1u, type_id);
    } else if (id.y == 0u) { // Bottom of world
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances.data[idx] = Instance(vec3<f32>(id), 1u, type_id);
    }
    // X-1
    if (id.x > 0u && !is_solid(id.x - 1u, id.y, id.z)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances.data[idx] = Instance(vec3<f32>(id), 2u, type_id);
    } else if (id.x == 0u) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances.data[idx] = Instance(vec3<f32>(id), 2u, type_id);
    }
    // X+1
    if (!is_solid(id.x + 1u, id.y, id.z)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances.data[idx] = Instance(vec3<f32>(id), 3u, type_id);
    }
    // Z-1
    if (id.z > 0u && !is_solid(id.x, id.y, id.z - 1u)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances.data[idx] = Instance(vec3<f32>(id), 5u, type_id);
    } else if (id.z == 0u) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances.data[idx] = Instance(vec3<f32>(id), 5u, type_id);
    }
    // Z+1
    if (!is_solid(id.x, id.y, id.z + 1u)) {
        let idx = atomicAdd(&indirect.instance_count, 1u);
        instances.data[idx] = Instance(vec3<f32>(id), 4u, type_id);
    }
}

// --- VERTEX SHADER ---

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) world_pos: vec3<f32>,
    @location(3) @interpolate(flat) voxel_type: u32,
};

@vertex
fn vertexMain(
    @builtin(vertex_index) v_idx: u32,
    @builtin(instance_index) i_idx: u32
) -> VertexOutput {
    let instance = instances.data[i_idx];
    let pos = instance.position;
    let face = instance.face_id;
    let type_id = instance.voxel_type;

    // Standard cube vertices logic
    // v_idx 0..5 are two triangles for a face
    // We construct the quad based on face ID
    
    var local_pos = vec3<f32>(0.0);
    var normal = vec3<f32>(0.0);
    var uv = vec2<f32>(0.0);

    let quad_idx = v_idx % 6u;
    
    // Quad UVs: 0,0 -> 1,0 -> 0,1 -> 0,1 -> 1,0 -> 1,1
    // Simplified: 0, 1, 2, 2, 1, 3
    var u = 0.0; 
    var v = 0.0;
    if (quad_idx == 1u || quad_idx == 4u) { u = 1.0; }
    if (quad_idx == 2u || quad_idx == 3u) { v = 1.0; }
    if (quad_idx == 5u) { u = 1.0; v = 1.0; }
    
    uv = vec2<f32>(u, v);

    // Offsets for faces
    if (face == 0u) { // Top (Y+)
        normal = vec3<f32>(0.0, 1.0, 0.0);
        local_pos = vec3<f32>(u, 1.0, v);
    } else if (face == 1u) { // Bottom (Y-)
        normal = vec3<f32>(0.0, -1.0, 0.0);
        local_pos = vec3<f32>(u, 0.0, 1.0 - v);
    } else if (face == 2u) { // Left (X-)
        normal = vec3<f32>(-1.0, 0.0, 0.0);
        local_pos = vec3<f32>(0.0, u, 1.0 - v);
    } else if (face == 3u) { // Right (X+)
        normal = vec3<f32>(1.0, 0.0, 0.0);
        local_pos = vec3<f32>(1.0, u, v);
    } else if (face == 4u) { // Front (Z+)
        normal = vec3<f32>(0.0, 0.0, 1.0);
        local_pos = vec3<f32>(u, v, 1.0);
    } else if (face == 5u) { // Back (Z-)
        normal = vec3<f32>(0.0, 0.0, -1.0);
        local_pos = vec3<f32>(1.0 - u, v, 0.0);
    }

    let world_p = pos + local_pos;
    var out: VertexOutput;
    out.position = camera.view_proj * vec4<f32>(world_p, 1.0);
    out.uv = uv;
    out.normal = normal;
    out.world_pos = world_p;
    out.voxel_type = type_id;
    return out;
}

// --- FRAGMENT SHADER ---

fn ray_box_dist(ray_origin: vec3<f32>, ray_dir: vec3<f32>, box_min: vec3<f32>, box_max: vec3<f32>) -> f32 {
    let t1 = (box_min - ray_origin) / ray_dir;
    let t2 = (box_max - ray_origin) / ray_dir;
    let tmin = min(t1, t2);
    let tmax = max(t1, t2);
    let t_enter = max(max(tmin.x, tmin.y), tmin.z);
    let t_exit = min(min(tmax.x, tmax.y), tmax.z);
    if (t_enter > t_exit || t_exit < 0.0) { return -1.0; }
    return max(0.0, t_enter);
}

fn raycast_shadow(origin: vec3<f32>, dir: vec3<f32>) -> f32 {
    let max_dist = 60.0; // Shadow distance
    let size = vec3<f32>(camera.world_size.xyz);
    
    // Step out of the surface slightly
    var start_pos = origin + dir * 0.05;
    
    // Check if we are inside world bounds
    if (start_pos.x < 0.0 || start_pos.x >= size.x ||
        start_pos.y < 0.0 || start_pos.y >= size.y ||
        start_pos.z < 0.0 || start_pos.z >= size.z) {
        return 1.0; // No shadow from outside world
    }

    // Fast Voxel Traversal (Amanatides & Woo)
    var x = floor(start_pos.x);
    var y = floor(start_pos.y);
    var z = floor(start_pos.z);
    
    let stepX = sign(dir.x);
    let stepY = sign(dir.y);
    let stepZ = sign(dir.z);
    
    let tDeltaX = abs(1.0 / dir.x);
    let tDeltaY = abs(1.0 / dir.y);
    let tDeltaZ = abs(1.0 / dir.z);
    
    var tMaxX = (floor(start_pos.x) + (stepX * 0.5 + 0.5) - start_pos.x) * tDeltaX;
    if (stepX < 0.0) { tMaxX = (start_pos.x - floor(start_pos.x)) * tDeltaX; }
    
    var tMaxY = (floor(start_pos.y) + (stepY * 0.5 + 0.5) - start_pos.y) * tDeltaY;
    if (stepY < 0.0) { tMaxY = (start_pos.y - floor(start_pos.y)) * tDeltaY; }
    
    var tMaxZ = (floor(start_pos.z) + (stepZ * 0.5 + 0.5) - start_pos.z) * tDeltaZ;
    if (stepZ < 0.0) { tMaxZ = (start_pos.z - floor(start_pos.z)) * tDeltaZ; }

    // Fix for 0 division logic in tMax if needed, but WGSL handles inf well usually
    
    var dist = 0.0;
    
    for(var i = 0; i < 64; i++) { // Max steps
        if (x < 0.0 || x >= size.x || y < 0.0 || y >= size.y || z < 0.0 || z >= size.z) {
            return 1.0; // Exited world
        }
        
        let vox = get_voxel(u32(x), u32(y), u32(z));
        if (vox != 0u) {
            return 0.2; // Shadowed
        }
        
        if (tMaxX < tMaxY) {
            if (tMaxX < tMaxZ) {
                x += stepX;
                dist = tMaxX;
                tMaxX += tDeltaX;
            } else {
                z += stepZ;
                dist = tMaxZ;
                tMaxZ += tDeltaZ;
            }
        } else {
            if (tMaxY < tMaxZ) {
                y += stepY;
                dist = tMaxY;
                tMaxY += tDeltaY;
            } else {
                z += stepZ;
                dist = tMaxZ;
                tMaxZ += tDeltaZ;
            }
        }
        
        if (dist > max_dist) { return 1.0; }
    }
    
    return 1.0;
}

@fragment
fn fragmentMain(in: VertexOutput) -> @location(0) vec4<f32> {
    // Texture coordinates (Atlas 2x2)
    // 1: Grass, 2: Stone, 3: Dirt, 4: Wood, 5: Leaf
    // UV layout: 
    // Grass Top: 0,0 (Top Left)
    // Stone: 1,0 (Top Right)
    // Dirt: 0,1 (Bottom Left)
    // Wood: 1,1 (Bottom Right)
    
    // We need to map voxel type to UV quadrant
    var uv_offset = vec2<f32>(0.0, 0.0);
    
    if (in.voxel_type == 1u) { // Grass
        // Check normal to see if top face. 
        if (in.normal.y > 0.5) { uv_offset = vec2<f32>(0.0, 0.0); } // Grass top
        else { uv_offset = vec2<f32>(0.0, 0.5); } // Side (use dirt for now or special side)
    } else if (in.voxel_type == 2u) { // Stone
        uv_offset = vec2<f32>(0.5, 0.0);
    } else if (in.voxel_type == 3u) { // Dirt
        uv_offset = vec2<f32>(0.0, 0.5);
    } else if (in.voxel_type == 4u) { // Wood
        uv_offset = vec2<f32>(0.5, 0.5);
    } else if (in.voxel_type == 5u) { // Leaves - use grass top for now tinted?
        uv_offset = vec2<f32>(0.0, 0.0); 
    }
    
    let final_uv = (in.uv * 0.5) + uv_offset;
    var color = textureSample(myTexture, mySampler, final_uv);
    
    if (in.voxel_type == 5u) { // Tint leaves
        color = color * vec4<f32>(0.2, 0.8, 0.2, 1.0);
    }

    // Lighting
    let sun = normalize(camera.sun_dir.xyz);
    let N = normalize(in.normal);
    let diff = max(dot(N, sun), 0.2);
    
    var shadow = 1.0;
    // Offset slightly towards normal to avoid self-shadow
    let shadow_origin = in.world_pos + N * 0.02;
    shadow = raycast_shadow(shadow_origin, sun);
    
    let ambient = 0.3;
    let light = min(1.0, (diff * shadow) + ambient);
    
    // Distance fog
    let dist = length(in.world_pos - camera.position.xyz);
    let fog_start = 800.0;
    let fog_end = 1200.0;
    let fog_factor = clamp((dist - fog_start) / (fog_end - fog_start), 0.0, 1.0);
    
    return mix(color * light, vec4<f32>(0.6, 0.8, 1.0, 1.0), fog_factor);
}

