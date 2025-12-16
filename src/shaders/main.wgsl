struct CameraUniforms {
    view_proj: mat4x4<f32>,
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec3<f32>,
    padding: f32,
};

struct Instance {
    position: vec3<f32>,
    type_id: u32,
    face_mask: u32, 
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
@group(0) @binding(0) var<uniform> camera: CameraUniforms;

@group(1) @binding(0) var mySampler: sampler;
@group(1) @binding(1) var myTexture: texture_2d<f32>;
@group(1) @binding(2) var<storage, read> instances_read: InstanceBuffer;
@group(1) @binding(3) var<storage, read> voxels: VoxelData;
@group(1) @binding(4) var<storage, read_write> instances_rw: InstanceBuffer;
@group(1) @binding(5) var<storage, read_write> draw_args: DrawIndirectArgs;

// World constants match JS
const WORLD_SIZE_X: u32 = 512u;
const WORLD_SIZE_Y: u32 = 128u;
const WORLD_SIZE_Z: u32 = 512u;
const MAX_INSTANCES: u32 = 2000000u;

fn get_voxel(x: u32, y: u32, z: u32) -> u32 {
    if (x >= WORLD_SIZE_X || y >= WORLD_SIZE_Y || z >= WORLD_SIZE_Z) { return 0u; }
    let idx = x + y * WORLD_SIZE_X + z * WORLD_SIZE_X * WORLD_SIZE_Y;
    return voxels.data[idx];
}

@compute @workgroup_size(8, 8, 4)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
    let x = id.x;
    let y = id.y;
    let z = id.z;

    if (x >= WORLD_SIZE_X || y >= WORLD_SIZE_Y || z >= WORLD_SIZE_Z) { return; }

    let voxel_type = get_voxel(x, y, z);
    if (voxel_type == 0u) { return; }

    // Face Culling
    var mask: u32 = 0u;
    
    // +X (Right)
    if (x == WORLD_SIZE_X - 1u || get_voxel(x + 1u, y, z) == 0u) { mask |= 1u; }
    // -X (Left)
    if (x == 0u || get_voxel(x - 1u, y, z) == 0u) { mask |= 2u; }
    // +Y (Top)
    if (y == WORLD_SIZE_Y - 1u || get_voxel(x, y + 1u, z) == 0u) { mask |= 4u; }
    // -Y (Bottom)
    if (y == 0u || get_voxel(x, y - 1u, z) == 0u) { mask |= 8u; }
    // +Z (Back)
    if (z == WORLD_SIZE_Z - 1u || get_voxel(x, y, z + 1u) == 0u) { mask |= 16u; }
    // -Z (Front)
    if (z == 0u || get_voxel(x, y, z - 1u) == 0u) { mask |= 32u; }

    if (mask == 0u) { return; }

    let index = atomicAdd(&draw_args.instance_count, 1u);
    if (index >= MAX_INSTANCES) { return; }

    instances_rw.instances[index].position = vec3<f32>(f32(x), f32(y), f32(z));
    instances_rw.instances[index].type_id = voxel_type;
    instances_rw.instances[index].face_mask = mask;
}

@vertex
fn vertexMain(@builtin(vertex_index) v_idx: u32, @builtin(instance_index) i_idx: u32) -> VertexOutput {
    let instance = instances_read.instances[i_idx];
    let pos = instance.position;
    let mask = instance.face_mask;

    var local_pos = vec3<f32>(0.0);
    var normal = vec3<f32>(0.0);
    var uv = vec2<f32>(0.0);

    let face_idx = v_idx / 6u;
    let vert_idx = v_idx % 6u;
    
    var visible = false;
    // Map face index to mask bit
    if (face_idx == 0u && (mask & 1u) != 0u) { visible = true; normal = vec3(1.0, 0.0, 0.0); }
    else if (face_idx == 1u && (mask & 2u) != 0u) { visible = true; normal = vec3(-1.0, 0.0, 0.0); }
    else if (face_idx == 2u && (mask & 4u) != 0u) { visible = true; normal = vec3(0.0, 1.0, 0.0); }
    else if (face_idx == 3u && (mask & 8u) != 0u) { visible = true; normal = vec3(0.0, -1.0, 0.0); }
    else if (face_idx == 4u && (mask & 16u) != 0u) { visible = true; normal = vec3(0.0, 0.0, 1.0); }
    else if (face_idx == 5u && (mask & 32u) != 0u) { visible = true; normal = vec3(0.0, 0.0, -1.0); }

    if (visible) {
        var px = 0.0; var py = 0.0;
        // 0,1,2, 2,1,3
        if (vert_idx == 0u) { px=0.0; py=0.0; }
        else if (vert_idx == 1u) { px=1.0; py=0.0; }
        else if (vert_idx == 2u) { px=0.0; py=1.0; }
        else if (vert_idx == 3u) { px=1.0; py=1.0; } // Triangle 2
        else if (vert_idx == 4u) { px=1.0; py=0.0; } // Triangle 2
        else { px=0.0; py=1.0; } // Triangle 2 (vert 2 repeated)
        
        // Fix strip order: 0, 1, 2,  2, 1, 3 -> Vertices are (0,0), (1,0), (0,1), (0,1), (1,0), (1,1)
        if (vert_idx == 3u) { px=0.0; py=1.0; }
        if (vert_idx == 4u) { px=1.0; py=0.0; }
        if (vert_idx == 5u) { px=1.0; py=1.0; }

        uv = vec2(px, 1.0 - py);

        // Map 2D quad to 3D cube face
        if (face_idx == 0u) { local_pos = vec3(1.0, py, 1.0 - px); } // +X
        else if (face_idx == 1u) { local_pos = vec3(0.0, py, px); } // -X
        else if (face_idx == 2u) { local_pos = vec3(px, 1.0, 1.0 - py); } // +Y
        else if (face_idx == 3u) { local_pos = vec3(px, 0.0, py); } // -Y
        else if (face_idx == 4u) { local_pos = vec3(px, py, 1.0); } // +Z
        else if (face_idx == 5u) { local_pos = vec3(1.0 - px, py, 0.0); } // -Z
    } else {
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

fn cast_ray_shadow(origin: vec3<f32>, direction: vec3<f32>, max_dist: f32) -> f32 {
    var p = origin;
    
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
    
    // Increased loop count for longer shadows
    for(var i: i32 = 0; i < 200; i++) {
        if (cx >= 0.0 && cx < f32(WORLD_SIZE_X) &&
            cy >= 0.0 && cy < f32(WORLD_SIZE_Y) &&
            cz >= 0.0 && cz < f32(WORLD_SIZE_Z)) {
            
            if (get_voxel(u32(cx), u32(cy), u32(cz)) != 0u) {
                return 0.1; 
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

@fragment
fn fragmentMain(in: VertexOutput) -> @location(0) vec4<f32> {
    var uv_offset = vec2<f32>(0.0, 0.0);
    
    // Atlas Mapping
    if (in.voxel_id == 1u) {
        if (in.normal.y > 0.5) { uv_offset = vec2(0.0, 0.0); } // Grass Top
        else if (in.normal.y < -0.5) { uv_offset = vec2(0.0, 0.5); } // Dirt Bottom
        else { uv_offset = vec2(0.0, 0.5); } // Sides (Dirt)
    } else if (in.voxel_id == 2u) {
        uv_offset = vec2(0.5, 0.0); // Stone
    } else if (in.voxel_id == 3u) {
        uv_offset = vec2(0.0, 0.5); // Dirt
    } else if (in.voxel_id == 4u) {
        uv_offset = vec2(0.5, 0.5); // Wood
    } else if (in.voxel_id == 5u) {
        uv_offset = vec2(0.0, 0.0); // Leaves
    }

    let tiled_uv = fract(in.uv) * 0.5 + uv_offset;
    var color = textureSample(myTexture, mySampler, tiled_uv);
    
    if (in.voxel_id == 5u) {
        color = color * vec4(0.3, 0.8, 0.3, 1.0);
    }

    // Lighting
    let sun = normalize(camera.sun_dir);
    let ambient = 0.4;
    let diff = max(dot(in.normal, sun), 0.0);
    
    var shadow = 1.0;
    if (diff > 0.0) {
        // Offset origin to prevent self-shadowing
        shadow = cast_ray_shadow(in.world_pos + in.normal * 0.01, sun, 60.0);
    }
    
    // Simple AO
    let d = distance(fract(in.uv), vec2(0.5));
    let ao = 1.0 - d * d * 0.5;
    
    let light = (ambient + diff * shadow) * ao;
    
    var final_color = color.rgb * light;
    
    // Fog
    let dist = distance(in.world_pos, camera.camera_pos.xyz);
    let fog_start = 300.0;
    let fog_end = 900.0;
    let fog_factor = clamp((dist - fog_start) / (fog_end - fog_start), 0.0, 1.0);
    let fog_color = vec3(0.6, 0.7, 0.9);
    
    final_color = mix(final_color, fog_color, fog_factor);
    
    return vec4(final_color, 1.0);
}
```Summary: Rewrote all core JS and WGSL files to resolve the "Unexpected end of input" error caused by truncation. Expanded the world to 512x128x512 voxels and increased shadow rendering distance in the shader.

