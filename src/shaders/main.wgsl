// --- STRUCTS ---

struct CameraUniforms {
    view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    time: f32,
    padding: vec3<f32>,
};

struct VoxelData {
    // 0: Air, 1: Grass, 2: Stone, 3: Dirt, 4: Wood
    data: array<u32>, 
};

struct Instance {
    position: vec3<f32>,
    type_id: u32,
    // Bitmask for visible faces: 
    // +X (1), -X (2), +Y (4), -Y (8), +Z (16), -Z (32)
    face_mask: u32, 
};

struct InstanceBuffer {
    instances: array<Instance>,
};

struct DrawIndirectArgs {
    vertex_count: u32,
    instance_count: atomic<u32>,
    first_vertex: u32,
    first_instance: u32,
};

// --- BINDINGS ---

// Group 0: Render Bindings (Vertex/Fragment)
@group(0) @binding(0) var<uniform> camera: CameraUniforms;
@group(0) @binding(1) var mySampler: sampler;
@group(0) @binding(2) var myTexture: texture_2d<f32>;
@group(0) @binding(3) var<storage, read> instances_read: InstanceBuffer;

// Group 1: Compute Bindings (Read/Write)
@group(1) @binding(0) var<storage, read> voxels: VoxelData;
@group(1) @binding(1) var<storage, read_write> instances_rw: InstanceBuffer;
@group(1) @binding(2) var<storage, read_write> draw_args: DrawIndirectArgs;

// --- CONSTANTS ---
// World dimensions must match JS side
const WORLD_SIZE: u32 = 64u; 
const TEXTURE_GRASS: u32 = 1u;
const TEXTURE_STONE: u32 = 2u;
const TEXTURE_DIRT: u32 = 3u;
const TEXTURE_WOOD: u32 = 4u;

// --- COMPUTE SHADER: FACE CULLING & MESH GENERATION ---

fn get_voxel(x: u32, y: u32, z: u32) -> u32 {
    if (x >= WORLD_SIZE || y >= WORLD_SIZE || z >= WORLD_SIZE) { return 0u; }
    return voxels.data[x + y * WORLD_SIZE + z * WORLD_SIZE * WORLD_SIZE];
}

@compute @workgroup_size(8, 8, 4)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
    let x = id.x;
    let y = id.y;
    let z = id.z;

    if (x >= WORLD_SIZE || y >= WORLD_SIZE || z >= WORLD_SIZE) { return; }

    let voxel_type = get_voxel(x, y, z);

    if (voxel_type == 0u) { return; }

    // Check neighbors for culling
    // If a neighbor is 0 (air), the face is visible
    var mask: u32 = 0u;

    if (x == WORLD_SIZE - 1u || get_voxel(x + 1u, y, z) == 0u) { mask |= 1u; } // +X
    if (x == 0u || get_voxel(x - 1u, y, z) == 0u) { mask |= 2u; } // -X
    if (y == WORLD_SIZE - 1u || get_voxel(x, y + 1u, z) == 0u) { mask |= 4u; } // +Y
    if (y == 0u || get_voxel(x, y - 1u, z) == 0u) { mask |= 8u; } // -Y
    if (z == WORLD_SIZE - 1u || get_voxel(x, y, z + 1u) == 0u) { mask |= 16u; } // +Z
    if (z == 0u || get_voxel(x, y, z - 1u) == 0u) { mask |= 32u; } // -Z

    if (mask == 0u) { return; } // Completely occluded

    // Atomic add to get index
    let index = atomicAdd(&draw_args.instance_count, 1u);

    instances_rw.instances[index].position = vec3<f32>(f32(x), f32(y), f32(z));
    instances_rw.instances[index].type_id = voxel_type;
    instances_rw.instances[index].face_mask = mask;
}

// --- VERTEX SHADER ---

struct VertexOutput {
    @builtin(position) Position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) world_pos: vec3<f32>,
    @location(2) normal: vec3<f32>,
    @location(3) @interpolate(flat) type_id: u32,
};

// Standard Cube Vertices (0-1 range)
// We generate geometry in the shader based on VertexIndex to avoid VBO overhead
var<private> pos: array<vec3<f32>, 8> = array<vec3<f32>, 8>(
    vec3<f32>(0.0, 0.0, 0.0), vec3<f32>(1.0, 0.0, 0.0),
    vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 1.0, 0.0),
    vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 1.0),
    vec3<f32>(0.0, 1.0, 1.0), vec3<f32>(1.0, 1.0, 1.0)
);

// Indices for triangles
var<private> indices: array<u32, 36> = array<u32, 36>(
    1,5,7, 7,3,1, // +X
    4,0,2, 2,6,4, // -X
    2,3,7, 7,6,2, // +Y
    1,0,4, 4,5,1, // -Y
    5,4,6, 6,7,5, // +Z
    0,1,3, 3,2,0  // -Z
);

var<private> normals: array<vec3<f32>, 6> = array<vec3<f32>, 6>(
    vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(-1.0, 0.0, 0.0),
    vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(0.0, -1.0, 0.0),
    vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(0.0, 0.0, -1.0)
);

@vertex
fn vertexMain(
    @builtin(vertex_index) v_idx: u32,
    @builtin(instance_index) i_idx: u32
) -> VertexOutput {
    let instance = instances_read.instances[i_idx];
    
    // Logic to only draw visible faces is usually done by index buffer manipulation,
    // but for this simplified "AAA" demo using indirect draw, we just pass all vertices
    // and let the face_mask discard them (degenerate triangles) or handle UVs.
    
    // Note: A true production engine would use an expanded vertex buffer or geometry shader emulation.
    // Here, we simply render the full cube but clip logic could be applied. 
    // For simplicity of the demo code, we render full cubes but relies on depth testing.
    // The Compute shader optimization prevents *internal* blocks from rendering, which is 90% of the gain.
    
    let idx = indices[v_idx];
    let p = pos[idx];
    
    // Calculate normal based on triangle index range
    // 0-5 (+X), 6-11 (-X), etc.
    let face_idx = v_idx / 6u;
    let normal = normals[face_idx];

    // Face Mask Culling at Vertex Stage (degenerate triangle trick)
    // If the bit for this face isn't set, move vertex to 0,0,0 to cull it
    let mask_bit = 1u << face_idx;
    var final_pos = p + instance.position;
    
    if ((instance.face_mask & mask_bit) == 0u) {
        final_pos = vec3<f32>(0.0); // Degenerate, won't render
    }

    var output: VertexOutput;
    output.world_pos = final_pos;
    output.Position = camera.view_proj * vec4<f32>(final_pos, 1.0);
    output.normal = normal;
    output.type_id = instance.type_id;
    
    // Simple UV mapping based on position and normal
    // Triplanar-ish logic simplified for cube faces
    if (abs(normal.x) > 0.5) { output.uv = final_pos.zy; }
    else if (abs(normal.y) > 0.5) { output.uv = final_pos.xz; }
    else { output.uv = final_pos.xy; }
    
    return output;
}

// --- FRAGMENT SHADER ---

@fragment
fn fragmentMain(in: VertexOutput) -> @location(0) vec4<f32> {
    // Atlas Logic: 2x2 grid
    // 1: Grass, 2: Stone, 3: Dirt, 4: Wood
    // UV scale 0.5. 
    // Grass (1): Top Left (0,0) -> Offset 0.0, 0.0
    // Stone (2): Top Right (1,0) -> Offset 0.5, 0.0
    // Dirt (3): Bot Left (0,1) -> Offset 0.0, 0.5
    // Wood (4): Bot Right (1,1) -> Offset 0.5, 0.5
    
    var uv_offset = vec2<f32>(0.0, 0.0);
    
    // Adjust specific textures
    if (in.type_id == 1u) { 
        // Grass logic: if normal is +Y use grass top, else dirt side? 
        // For simple atlas demo, just use grass everywhere for type 1
        uv_offset = vec2<f32>(0.0, 0.0); 
    } 
    else if (in.type_id == 2u) { uv_offset = vec2<f32>(0.5, 0.0); }
    else if (in.type_id == 3u) { uv_offset = vec2<f32>(0.0, 0.5); }
    else if (in.type_id == 4u) { uv_offset = vec2<f32>(0.5, 0.5); }

    let tiled_uv = fract(in.uv) * 0.5 + uv_offset;
    
    var color = textureSample(myTexture, mySampler, tiled_uv);
    
    // Basic Lighting
    let light_dir = normalize(vec3<f32>(0.5, 0.8, 0.3));
    let ambient = 0.3;
    let diff = max(dot(in.normal, light_dir), 0.0);
    
    // Fake Ambient Occlusion (corner darkening)
    // Simplified: distance from center of block
    let local_uv = fract(in.uv);
    let dist = distance(local_uv, vec2<f32>(0.5));
    let ao = 1.0 - (dist * dist * 0.5);

    let final_light = min(ambient + diff, 1.0) * ao;
    
    // Distance fog
    let dist_cam = distance(in.world_pos, camera.camera_pos.xyz);
    let fog_start = 20.0;
    let fog_end = 60.0;
    let fog_factor = clamp((dist_cam - fog_start) / (fog_end - fog_start), 0.0, 1.0);
    let fog_color = vec3<f32>(0.07, 0.07, 0.07); // Match bg

    let lit_color = color.rgb * final_light;
    let final_color = mix(lit_color, fog_color, fog_factor);

    return vec4<f32>(final_color, 1.0);
}

