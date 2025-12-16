struct CameraUniforms {
    view_proj: mat4x4<f32>,
    view: mat4x4<f32>, // Added View Matrix
    proj: mat4x4<f32>, // Added Proj Matrix
    camera_pos: vec4<f32>,
    sun_dir: vec3<f32>,
    padding: f32,
};

struct Instance {
    position: vec3<f32>,
    type_id: u32,
    face_mask: u32, // Bitmask: +x, -x, +y, -y, +z, -z
};

struct InstanceBuffer {
    instances: array<Instance>,
};

struct VoxelData {
    data: array<u32>,
};

struct DrawIndirectArgs {
    vertex_count: u32,
    instance_count: atomic<u32>,
    first_vertex: u32,
    first_instance: u32,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) world_pos: vec3<f32>,
    @location(3) voxel_id: u32,
};

// --- BINDINGS ---
// Group 0: Common
@group(0) @binding(0) var<uniform> camera: CameraUniforms;

// Group 1: Resources
@group(1) @binding(0) var mySampler: sampler;
@group(1) @binding(1) var myTexture: texture_2d<f32>;
@group(1) @binding(2) var<storage, read> instances_read: InstanceBuffer;
@group(1) @binding(3) var<storage, read> voxels: VoxelData;
@group(1) @binding(4) var<storage, read_write> instances_rw: InstanceBuffer;
@group(1) @binding(5) var<storage, read_write> draw_args: DrawIndirectArgs;

// Constants
const WORLD_SIZE_X: u32 = 384u;
const WORLD_SIZE_Y: u32 = 128u;
const WORLD_SIZE_Z: u32 = 384u;
const MAX_INSTANCES: u32 = 2000000u;

// Helper to get voxel (read-only)
fn get_voxel(x: u32, y: u32, z: u32) -> u32 {
    if (x >= WORLD_SIZE_X || y >= WORLD_SIZE_Y || z >= WORLD_SIZE_Z) { return 0u; }
    // Voxel mapping: x + y*SX + z*SX*SY (Matches JS VoxelWorld)
    let idx = x + y * WORLD_SIZE_X + z * WORLD_SIZE_X * WORLD_SIZE_Y;
    return voxels.data[idx];
}

// --- COMPUTE SHADER ---
@compute @workgroup_size(8, 8, 4)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
    let x = id.x;
    let y = id.y;
    let z = id.z;

    if (x >= WORLD_SIZE_X || y >= WORLD_SIZE_Y || z >= WORLD_SIZE_Z) { return; }

    let voxel_type = get_voxel(x, y, z);
    if (voxel_type == 0u) { return; } // Air

    // Face Culling
    var mask: u32 = 0u;
    
    // +X
    if (x == WORLD_SIZE_X - 1u || get_voxel(x + 1u, y, z) == 0u) { mask |= 1u; }
    // -X
    if (x == 0u || get_voxel(x - 1u, y, z) == 0u) { mask |= 2u; }
    // +Y
    if (y == WORLD_SIZE_Y - 1u || get_voxel(x, y + 1u, z) == 0u) { mask |= 4u; }
    // -Y
    if (y == 0u || get_voxel(x, y - 1u, z) == 0u) { mask |= 8u; }
    // +Z
    if (z == WORLD_SIZE_Z - 1u || get_voxel(x, y, z + 1u) == 0u) { mask |= 16u; }
    // -Z
    if (z == 0u || get_voxel(x, y, z - 1u) == 0u) { mask |= 32u; }

    if (mask == 0u) { return; } // Completely hidden

    // Add Instance
    let index = atomicAdd(&draw_args.instance_count, 1u);
    if (index >= MAX_INSTANCES) { return; }

    instances_rw.instances[index].position = vec3<f32>(f32(x), f32(y), f32(z));
    instances_rw.instances[index].type_id = voxel_type;
    instances_rw.instances[index].face_mask = mask;
}

// --- VERTEX SHADER ---
// Cube Vertices for a unit cube [0,1]
// We generate them procedurally based on vertex index
// 6 faces * 2 triangles * 3 verts = 36 vertices
// But we only emit vertices for active faces? 
// For simplicity in instancing, we'll just emit 36 vertices and degenerate the ones for masked faces,
// OR we check face mask in vertex shader and discard?
// Easier: Just emit 36 vertices always, and let the rasterizer cull backfaces / depth test.
// Optimization: Scale vertices to 0 if face is masked.

@vertex
fn vertexMain(
    @builtin(vertex_index) v_idx: u32, 
    @builtin(instance_index) i_idx: u32
) -> VertexOutput {
    let instance = instances_read.instances[i_idx];
    let pos = instance.position;
    let mask = instance.face_mask;

    // Cube standard vertices (Pos, Normal, UV)
    // 6 faces, 6 vertices each
    var local_pos = vec3<f32>(0.0);
    var normal = vec3<f32>(0.0);
    var uv = vec2<f32>(0.0);

    // Face indices
    let face_idx = v_idx / 6u;
    let vert_idx = v_idx % 6u;
    
    // Check mask
    // 0=+x, 1=-x, 2=+y, 3=-y, 4=+z, 5=-z
    // Mask bits: 1, 2, 4, 8, 16, 32
    var visible = false;
    if (face_idx == 0u && (mask & 1u) != 0u) { visible = true; normal = vec3(1.0, 0.0, 0.0); }
    else if (face_idx == 1u && (mask & 2u) != 0u) { visible = true; normal = vec3(-1.0, 0.0, 0.0); }
    else if (face_idx == 2u && (mask & 4u) != 0u) { visible = true; normal = vec3(0.0, 1.0, 0.0); }
    else if (face_idx == 3u && (mask & 8u) != 0u) { visible = true; normal = vec3(0.0, -1.0, 0.0); }
    else if (face_idx == 4u && (mask & 16u) != 0u) { visible = true; normal = vec3(0.0, 0.0, 1.0); }
    else if (face_idx == 5u && (mask & 32u) != 0u) { visible = true; normal = vec3(0.0, 0.0, -1.0); }

    if (visible) {
        // Quad vertices: 0, 1, 2, 2, 1, 3 (Strip-like order for 2 tris)
        // 0: (0,0), 1: (1,0), 2: (0,1), 3: (1,1)
        var px = 0.0; var py = 0.0;
        if (vert_idx == 0u) { px=0.0; py=0.0; }
        if (vert_idx == 1u) { px=1.0; py=0.0; }
        if (vert_idx == 2u) { px=0.0; py=1.0; }
        if (vert_idx == 3u) { px=0.0; py=1.0; } // repeat
        if (vert_idx == 4u) { px=1.0; py=0.0; } // repeat
        if (vert_idx == 5u) { px=1.0; py=1.0; }
        
        uv = vec2(px, 1.0 - py); // Flip V

        // Transform 2D quad to 3D face
        if (face_idx == 0u) { local_pos = vec3(1.0, py, 1.0 - px); } // +X
        if (face_idx == 1u) { local_pos = vec3(0.0, py, px); } // -X
        if (face_idx == 2u) { local_pos = vec3(px, 1.0, 1.0 - py); } // +Y
        if (face_idx == 3u) { local_pos = vec3(px, 0.0, py); } // -Y
        if (face_idx == 4u) { local_pos = vec3(px, py, 1.0); } // +Z
        if (face_idx == 5u) { local_pos = vec3(1.0 - px, py, 0.0); } // -Z
    } else {
        // Degenerate
        local_pos = vec3(0.0);
    }
    
    let world_pos = pos + local_pos;
    
    var out: VertexOutput;
    out.position = camera.view_proj * vec4<f32>(world_pos, 1.0);
    out.uv = uv;
    out.normal = normal;
    out.world_pos = world_pos;
    out.voxel_id = instance.type_id;
    return out;
}

// --- SHADOW RAYCAST ---
fn cast_ray_shadow(origin: vec3<f32>, direction: vec3<f32>, max_dist: f32) -> f32 {
    var p = origin;
    
    // Grid alignment
    var cx = floor(p.x);
    var cy = floor(p.y);
    var cz = floor(p.z);
    
    let stepX = sign(direction.x);
    let stepY = sign(direction.y);
    let stepZ = sign(direction.z);
    
    let tDeltaX = select(1e30, abs(1.0 / direction.x), direction.x != 0.0);
    let tDeltaY = select(1e30, abs(1.0 / direction.y), direction.y != 0.0);
    let tDeltaZ = select(1e30, abs(1.0 / direction.z), direction.z != 0.0);
    
    var tMaxX: f32;
    var tMaxY: f32;
    var tMaxZ: f32;
    
    if (stepX > 0.0) { tMaxX = (cx + 1.0 - p.x) * tDeltaX; } else { tMaxX = (p.x - cx) * tDeltaX; }
    if (stepY > 0.0) { tMaxY = (cy + 1.0 - p.y) * tDeltaY; } else { tMaxY = (p.y - cy) * tDeltaY; }
    if (stepZ > 0.0) { tMaxZ = (cz + 1.0 - p.z) * tDeltaZ; } else { tMaxZ = (p.z - cz) * tDeltaZ; }

    var dist = 0.0;
    
    // Loop
    for(var i: i32 = 0; i < 100; i++) {
        // Sample
        if (cx >= 0.0 && cx < f32(WORLD_SIZE_X) &&
            cy >= 0.0 && cy < f32(WORLD_SIZE_Y) &&
            cz >= 0.0 && cz < f32(WORLD_SIZE_Z)) {
            
            if (get_voxel(u32(cx), u32(cy), u32(cz)) != 0u) {
                return 0.1; // Shadow
            }
        }
        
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
    
    return 1.0;
}

// --- FRAGMENT SHADER ---
@fragment
fn fragmentMain(in: VertexOutput) -> @location(0) vec4<f32> {
    // Atlas: 2x2. 
    // 1=Grass (Top), 2=Stone, 3=Dirt, 4=Wood
    // Indices: Grass(Top)=0,0 (but grass block needs side?)
    // Simplified: 
    // ID 1 (Grass): Top=Grass, Bottom=Dirt, Side=Grass
    // ID 2 (Stone): Stone
    // ID 3 (Dirt): Dirt
    // ID 4 (Wood): Wood
    // ID 5 (Leaves): Grass color tint?
    
    var uv_offset = vec2<f32>(0.0, 0.0);
    
    if (in.voxel_id == 1u) {
        if (in.normal.y > 0.5) { uv_offset = vec2(0.0, 0.0); } // Grass Top
        else if (in.normal.y < -0.5) { uv_offset = vec2(0.0, 0.5); } // Dirt (Bottom)
        else { uv_offset = vec2(0.0, 0.0); } // Grass Side (Reuse top for now or use dirt?)
        // Let's use Dirt for side for now if we want "grass block" look? 
        // Or Top Left is Grass Top, Bottom Left is Dirt. 
        // Let's assume Top-Left (0,0) is Grass Top.
        // Let's assume Top-Right (0.5, 0) is Stone.
        // Let's assume Bottom-Left (0, 0.5) is Dirt.
        // Let's assume Bottom-Right (0.5, 0.5) is Wood.
    } else if (in.voxel_id == 2u) {
        uv_offset = vec2(0.5, 0.0); // Stone
    } else if (in.voxel_id == 3u) {
        uv_offset = vec2(0.0, 0.5); // Dirt
    } else if (in.voxel_id == 4u) {
        uv_offset = vec2(0.5, 0.5); // Wood
    } else if (in.voxel_id == 5u) {
        uv_offset = vec2(0.0, 0.0); // Leaves (Grass texture for now)
    }

    let tiled_uv = fract(in.uv) * 0.5 + uv_offset;
    var color = textureSample(myTexture, mySampler, tiled_uv);
    
    // Leaves tint
    if (in.voxel_id == 5u) {
        color = color * vec4(0.2, 0.8, 0.2, 1.0);
    }

    // Lighting
    let sun = normalize(camera.sun_dir);
    let ambient = 0.3;
    let diff = max(dot(in.normal, sun), 0.0);
    
    var shadow = 1.0;
    if (diff > 0.0) {
        shadow = cast_ray_shadow(in.world_pos + in.normal * 0.05, sun, 40.0);
    }
    
    // AO (Distance from center of face)
    let d = distance(fract(in.uv), vec2(0.5));
    let ao = 1.0 - d * d * 0.4;
    
    let light = (ambient + diff * shadow) * ao;
    
    var final_color = color.rgb * light;
    
    // Fog
    let dist = distance(in.world_pos, camera.camera_pos.xyz);
    let fog_start = 200.0;
    let fog_end = 800.0;
    let fog_factor = clamp((dist - fog_start) / (fog_end - fog_start), 0.0, 1.0);
    let fog_color = vec3(0.6, 0.7, 0.9);
    
    final_color = mix(final_color, fog_color, fog_factor);
    
    return vec4(final_color, 1.0);
}

