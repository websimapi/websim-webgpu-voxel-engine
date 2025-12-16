struct CameraUniforms {
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
    position: vec3<f32>,
    pad1: f32,
    world_size: vec3<f32>,
    pad2: f32,
    sun_dir: vec3<f32>,
    pad3: f32,
    time: f32,
    pad4: vec3<f32>,
};

struct InstanceData {
    x: f32, y: f32, z: f32, face: u32,
    type_id: u32, p1: u32, p2: u32, p3: u32,
};

struct Instances {
    data: array<InstanceData>,
};

struct IndirectArgs {
    vertex_count: u32,
    instance_count: atomic<u32>,
    first_vertex: u32,
    first_instance: u32,
};

@group(0) @binding(0) var<uniform> camera: CameraUniforms;
@group(0) @binding(1) var<storage, read> voxels: array<u32>;
@group(0) @binding(2) var mySampler: sampler;
@group(0) @binding(3) var myTexture: texture_2d<f32>;

@group(1) @binding(0) var<storage, read_write> instances_write: Instances;
@group(1) @binding(1) var<storage, read_write> indirect: IndirectArgs;

@group(2) @binding(0) var<storage, read> instances_read: Instances;

fn get_idx(x: u32, y: u32, z: u32) -> u32 {
    let s = vec3<u32>(camera.world_size.xyz);
    return x + y * s.x + z * s.x * s.y;
}

fn is_solid(x: u32, y: u32, z: u32) -> bool {
    let s = vec3<u32>(camera.world_size.xyz);
    if (x >= s.x || y >= s.y || z >= s.z) { return false; }
    return voxels[get_idx(x, y, z)] != 0u;
}

fn append_face(x: u32, y: u32, z: u32, face: u32, type_id: u32) {
    let idx = atomicAdd(&indirect.instance_count, 1u);
    instances_write.data[idx] = InstanceData(f32(x), f32(y), f32(z), face, type_id, 0u, 0u, 0u);
}

@compute @workgroup_size(8, 8, 4)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
    let s = vec3<u32>(camera.world_size.xyz);
    if (id.x >= s.x || id.y >= s.y || id.z >= s.z) { return; }

    let voxel = voxels[get_idx(id.x, id.y, id.z)];
    if (voxel == 0u) { return; }

    // X+
    if (!is_solid(id.x + 1u, id.y, id.z)) { append_face(id.x, id.y, id.z, 0u, voxel); }
    // X-
    if (id.x == 0u || !is_solid(id.x - 1u, id.y, id.z)) { append_face(id.x, id.y, id.z, 1u, voxel); }
    // Y+
    if (!is_solid(id.x, id.y + 1u, id.z)) { append_face(id.x, id.y, id.z, 2u, voxel); }
    // Y-
    if (id.y == 0u || !is_solid(id.x, id.y - 1u, id.z)) { append_face(id.x, id.y, id.z, 3u, voxel); }
    // Z+
    if (!is_solid(id.x, id.y, id.z + 1u)) { append_face(id.x, id.y, id.z, 4u, voxel); }
    // Z-
    if (id.z == 0u || !is_solid(id.x, id.y, id.z - 1u)) { append_face(id.x, id.y, id.z, 5u, voxel); }
}

struct VertexOutput {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) world_pos: vec3<f32>,
    @location(2) normal: vec3<f32>,
    @location(3) @interpolate(flat) voxel_id: u32,
    @location(4) shadow_bias_pos: vec3<f32>,
};

@vertex
fn vertexMain(@builtin(vertex_index) v_idx: u32, @builtin(instance_index) i_idx: u32) -> VertexOutput {
    let inst = instances_read.data[i_idx];
    let base_pos = vec3<f32>(inst.x, inst.y, inst.z);
    
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
        vec2<f32>(0.0, 1.0), vec2<f32>(1.0, 0.0), vec2<f32>(1.0, 1.0)
    );
    let c = corners[v_idx];
    
    var local_p = vec3<f32>(0.0);
    var norm = vec3<f32>(0.0);
    
    switch inst.face {
        case 0u: { local_p = vec3<f32>(1.0, c.y, 1.0 - c.x); norm = vec3<f32>(1.0, 0.0, 0.0); }
        case 1u: { local_p = vec3<f32>(0.0, c.y, c.x); norm = vec3<f32>(-1.0, 0.0, 0.0); }
        case 2u: { local_p = vec3<f32>(c.x, 1.0, 1.0 - c.y); norm = vec3<f32>(0.0, 1.0, 0.0); }
        case 3u: { local_p = vec3<f32>(c.x, 0.0, c.y); norm = vec3<f32>(0.0, -1.0, 0.0); }
        case 4u: { local_p = vec3<f32>(c.x, c.y, 1.0); norm = vec3<f32>(0.0, 0.0, 1.0); }
        case 5u: { local_p = vec3<f32>(1.0 - c.x, c.y, 0.0); norm = vec3<f32>(0.0, 0.0, -1.0); }
        default: {}
    }
    
    let w_pos = base_pos + local_p;
    
    var out: VertexOutput;
    out.clip_pos = camera.proj * camera.view * vec4<f32>(w_pos, 1.0);
    out.uv = c;
    out.world_pos = w_pos;
    out.normal = norm;
    out.voxel_id = inst.type_id;
    out.shadow_bias_pos = w_pos + norm * 0.05;
    return out;
}

fn raytrace(start: vec3<f32>, dir: vec3<f32>) -> f32 {
    let s = vec3<f32>(camera.world_size.xyz);
    var p = start;
    let step = dir * 0.8; // Step size
    
    for (var i = 0; i < 80; i++) {
        p += step;
        if (p.y >= s.y) { return 1.0; } // Reached sky
        if (p.x < 0.0 || p.x >= s.x || p.y < 0.0 || p.z < 0.0 || p.z >= s.z) { continue; }
        
        if (is_solid(u32(p.x), u32(p.y), u32(p.z))) {
            return 0.1; // Hit something
        }
    }
    return 1.0;
}

@fragment
fn fragmentMain(in: VertexOutput) -> @location(0) vec4<f32> {
    var uv_off = vec2<f32>(0.0, 0.0);
    // Atlas: TL=Grass, TR=Stone, BL=Dirt, BR=Wood
    if (in.voxel_id == 1u) { if (in.normal.y > 0.5) { uv_off = vec2<f32>(0.0, 0.0); } else { uv_off = vec2<f32>(0.0, 0.5); } } // Grass/Dirt side
    else if (in.voxel_id == 2u) { uv_off = vec2<f32>(0.5, 0.0); } // Stone
    else if (in.voxel_id == 3u) { uv_off = vec2<f32>(0.0, 0.5); } // Dirt
    else if (in.voxel_id == 4u) { uv_off = vec2<f32>(0.5, 0.5); } // Trunk
    else if (in.voxel_id == 5u) { uv_off = vec2<f32>(0.0, 0.0); } // Leaves
    
    let texColor = textureSample(myTexture, mySampler, in.uv * 0.5 + uv_off);
    if (texColor.a < 0.5) { discard; }

    let sun = normalize(camera.sun_dir);
    let diff = max(dot(in.normal, sun), 0.0);
    let ambient = 0.4;
    
    var shadow = 1.0;
    if (diff > 0.0) {
        shadow = raytrace(in.shadow_bias_pos, sun);
    }
    
    let brightness = ambient + diff * shadow * 0.8;
    
    // Simple fog
    let dist = distance(in.world_pos, camera.position);
    let fog = clamp((dist - 500.0) / 500.0, 0.0, 1.0);
    let sky = vec3<f32>(0.5, 0.7, 0.95);
    
    return vec4<f32>(mix(texColor.rgb * brightness, sky, fog), 1.0);
}

