struct Uniforms {
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    world_size: vec4<f32>,
    sun_dir: vec4<f32>,
    time: vec4<f32>,
    inv_view_proj: mat4x4<f32>,
}

struct Instance {
    position: vec3<f32>,
    type_id: u32,
}

struct Instances {
    data: array<Instance>,
}

struct IndirectArgs {
    vertex_count: u32,
    instance_count: atomic<u32>,
    first_vertex: u32,
    first_instance: u32,
}

@group(0) @binding(0) var<uniform> camera: Uniforms;
@group(0) @binding(1) var<storage, read> voxels: array<u32>;
@group(0) @binding(2) var mySampler: sampler;
@group(0) @binding(3) var myTexture: texture_2d<f32>;

@group(1) @binding(0) var<storage, read_write> instances: Instances;
@group(1) @binding(1) var<storage, read_write> indirect: IndirectArgs;

@group(2) @binding(0) var<storage, read> instances_read: Instances;

// --- Helper Functions ---

fn get_voxel(x: u32, y: u32, z: u32) -> u32 {
    let size = vec3<u32>(u32(camera.world_size.x), u32(camera.world_size.y), u32(camera.world_size.z));
    if (x >= size.x || y >= size.y || z >= size.z) { return 0u; }
    return voxels[x + y * size.x + z * size.x * size.y];
}

fn is_solid(x: u32, y: u32, z: u32) -> bool {
    return get_voxel(x, y, z) != 0u;
}

// --- Compute Shader ---

@compute @workgroup_size(8, 8, 4)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec3<u32>(u32(camera.world_size.x), u32(camera.world_size.y), u32(camera.world_size.z));
    if (id.x >= size.x || id.y >= size.y || id.z >= size.z) { return; }
    
    let type_id = get_voxel(id.x, id.y, id.z);
    if (type_id == 0u) { return; }
    
    // Check if hidden (surrounded by solids)
    let left = is_solid(id.x - 1u, id.y, id.z);
    let right = is_solid(id.x + 1u, id.y, id.z);
    let down = is_solid(id.x, id.y - 1u, id.z);
    let up = is_solid(id.x, id.y + 1u, id.z);
    let back = is_solid(id.x, id.y, id.z - 1u);
    let front = is_solid(id.x, id.y, id.z + 1u);
    
    if (left && right && down && up && back && front) { return; }
    
    // Visible
    let idx = atomicAdd(&indirect.instance_count, 1u);
    instances.data[idx] = Instance(vec3<f32>(id), type_id);
}

// --- Vertex Shader ---

struct VertexInput {
    @builtin(vertex_index) vertexIndex : u32,
    @builtin(instance_index) instanceIndex : u32,
}

struct VertexOutput {
    @builtin(position) position : vec4<f32>,
    @location(0) uv : vec2<f32>,
    @location(1) normal : vec3<f32>,
    @location(2) world_pos : vec3<f32>,
    @location(3) shadow_bias_pos : vec3<f32>,
}

@vertex
fn vertexMain(in: VertexInput) -> VertexOutput {
    let instance = instances_read.data[in.instanceIndex];
    let pos = instance.position;
    
    // Cube Vertices
    var p = vec3<f32>(0.0);
    var n = vec3<f32>(0.0);
    var uv = vec2<f32>(0.0);
    
    // 0-5 are indices for 2 triangles of a face? 
    // Wait, drawIndirect uses 6 vertices per instance?
    // No, standard cube is 36 vertices. 
    // But here we might be using a geometry shader approach or simple instancing of a full cube?
    // The renderer sets vertex_count = 6? No, usually 36 for a cube.
    // The renderer code says: `this.device.queue.writeBuffer(this.indirectBuffer, 0, new Uint32Array([6, 0, 0, 0]));`
    // Wait, 6 vertices is just ONE quad. 
    // If the renderer is drawing 36 vertices (cube), it should say 36.
    // If we assume the renderer sets 36, or we are doing face culling in compute?
    // The compute shader just outputs "voxels", not "faces". So we need to draw a full cube (36 verts) per instance.
    // I need to update the IndirectBuffer write in JS or handle 36 verts here.
    // Let's assume the renderer meant 36. Or I can hardcode vertices here based on vertexIndex.
    
    // Standard Cube from 0..1
    // Let's generate vertices on the fly based on vertexIndex 0..35
    let cube_idx = in.vertexIndex % 36u;
    
    // Hardcoded cube data is bulky.
    // Let's use a simpler mapping logic.
    // Faces: 0: -X, 1: +X, 2: -Y, 3: +Y, 4: -Z, 5: +Z
    let face = cube_idx / 6u;
    let v_idx = cube_idx % 6u;
    
    var local_pos = vec3<f32>(0.0);
    
    // Quad coords (0,0), (1,0), (0,1), (0,1), (1,0), (1,1)
    let quad_x = array<f32, 6>(0.0, 1.0, 0.0, 0.0, 1.0, 1.0);
    let quad_y = array<f32, 6>(0.0, 0.0, 1.0, 1.0, 0.0, 1.0);
    let qx = quad_x[v_idx];
    let qy = quad_y[v_idx];
    
    uv = vec2<f32>(qx, qy); // Default UV
    
    if (face == 0u) { // -X (Left)
        local_pos = vec3<f32>(0.0, qy, qx); n = vec3<f32>(-1.0, 0.0, 0.0);
    } else if (face == 1u) { // +X (Right)
        local_pos = vec3<f32>(1.0, qy, 1.0 - qx); n = vec3<f32>(1.0, 0.0, 0.0);
    } else if (face == 2u) { // -Y (Bottom)
        local_pos = vec3<f32>(qx, 0.0, 1.0 - qy); n = vec3<f32>(0.0, -1.0, 0.0);
    } else if (face == 3u) { // +Y (Top)
        local_pos = vec3<f32>(qx, 1.0, qy); n = vec3<f32>(0.0, 1.0, 0.0);
    } else if (face == 4u) { // -Z (Back)
        local_pos = vec3<f32>(1.0 - qx, qy, 0.0); n = vec3<f32>(0.0, 0.0, -1.0);
    } else { // +Z (Front)
        local_pos = vec3<f32>(qx, qy, 1.0); n = vec3<f32>(0.0, 0.0, 1.0);
    }
    
    let world_p = pos + local_pos;
    var output : VertexOutput;
    output.position = camera.proj * camera.view * vec4<f32>(world_p, 1.0);
    output.world_pos = world_p;
    output.normal = n;
    
    // UV Mapping based on type
    // Atlas is 2x2. 
    // 1: Grass (Top: 0,0), (Side: 0,1), (Bot: 1,0)?
    // Let's use simple mapping:
    // Type 1 (Grass): Top(0,0), Side(0,0), Bot(1,0) - wait, prompt says Top-left green, Top-right stone, Bot-left dirt, Bot-right wood.
    // 0,0=Grass, 1,0=Stone, 0,1=Dirt, 1,1=Wood
    
    var tile = vec2<f32>(0.0, 0.0);
    if (instance.type_id == 1u) { // Grass
        if (face == 3u) { tile = vec2<f32>(0.0, 0.0); } // Top
        else if (face == 2u) { tile = vec2<f32>(0.0, 1.0); } // Bottom (Dirt)
        else { tile = vec2<f32>(0.0, 1.0); } // Side (Dirt for now, should be grass side but atlas limited)
    } else if (instance.type_id == 2u) { // Stone
        tile = vec2<f32>(1.0, 0.0);
    } else if (instance.type_id == 3u) { // Dirt
        tile = vec2<f32>(0.0, 1.0);
    } else if (instance.type_id == 4u) { // Wood Log
        if (face == 3u || face == 2u) { tile = vec2<f32>(1.0, 1.0); } // Top/Bot Rings
        else { tile = vec2<f32>(1.0, 1.0); } // Side Bark
    } else if (instance.type_id == 5u) { // Leaves
        tile = vec2<f32>(0.0, 0.0); // Use grass texture for leaves for now
    }
    
    output.uv = (tile + uv) * 0.5; // Scale to 0.5 for 2x2 grid
    output.shadow_bias_pos = world_p + n * 0.05;

    return output;
}

// --- Fragment Shader ---

// Noise Functions
fn hash(p: vec2<f32>) -> f32 {
    var p3 = fract(vec3<f32>(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

fn noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i + vec2<f32>(0.0,0.0)), hash(i + vec2<f32>(1.0,0.0)), u.x),
               mix(hash(i + vec2<f32>(0.0,1.0)), hash(i + vec2<f32>(1.0,1.0)), u.x), u.y);
}

fn fbm(p: vec2<f32>) -> f32 {
    var v = 0.0;
    var a = 0.5;
    var pos = p;
    let rot = mat2x2<f32>(0.8, 0.6, -0.6, 0.8);
    for (var i = 0; i < 5; i++) {
        v += a * noise(pos);
        pos = rot * pos * 2.1 + vec2<f32>(1.3, 2.8);
        a *= 0.5;
    }
    return v;
}

fn cloud_density(pos: vec3<f32>) -> f32 {
    let h_min = 160.0;
    let h_max = 240.0;
    if (pos.y < h_min || pos.y > h_max) { return 0.0; }

    let time = camera.time.x;
    let wind = vec2<f32>(time * 8.0, time * 3.0);
    
    let uv = (pos.xz + wind) * 0.0025;
    var den = fbm(uv);
    
    let uv2 = (pos.xz + wind * 1.5) * 0.006;
    den -= fbm(uv2) * 0.35;
    
    let h_mid = (h_min + h_max) * 0.5;
    let h_range = (h_max - h_min) * 0.5;
    let h_norm = (pos.y - h_mid) / h_range;
    let h_fade = 1.0 - h_norm * h_norm;
    
    den *= smoothstep(0.0, 1.0, h_fade);
    
    return smoothstep(0.35, 0.75, den);
}

fn cloud_shadow(pos: vec3<f32>, sun_dir: vec3<f32>) -> f32 {
    let h_min = 160.0;
    let h_max = 240.0;
    
    if (pos.y > h_max) { return 1.0; }
    if (sun_dir.y <= 0.0) { return 0.0; } 
    
    let t1 = (h_min - pos.y) / sun_dir.y;
    let t2 = (h_max - pos.y) / sun_dir.y;
    
    let t_enter = max(0.0, t1);
    let t_exit = t2;
    
    if (t_exit < t_enter) { return 1.0; }
    
    let steps = 4; 
    let step_size = (t_exit - t_enter) / f32(steps);
    var t = t_enter + step_size * 0.5;
    var optical_depth = 0.0;
    
    for (var i = 0; i < steps; i++) {
        let p = pos + sun_dir * t;
        let den = cloud_density(p);
        optical_depth += den * step_size * 0.08;
        t += step_size;
    }
    return exp(-optical_depth);
}

fn voxel_trace(start: vec3<f32>, dir: vec3<f32>) -> f32 {
    // Simple Shadow Ray Trace through Voxels
    // A proper voxel traversal is better but this is a lightweight loop check
    let s = vec3<f32>(camera.world_size.xyz);
    var p = start;
    let step_vec = dir * 0.8; 
    
    for (var i = 0; i < 60; i++) {
        p += step_vec;
        if (p.y >= s.y || p.x < 0.0 || p.x >= s.x || p.z < 0.0 || p.z >= s.z) { return 1.0; }
        if (is_solid(u32(p.x), u32(p.y), u32(p.z))) { return 0.0; }
    }
    return 1.0;
}

@fragment
fn fragmentMain(in: VertexOutput) -> @location(0) vec4<f32> {
    let texColor = textureSample(myTexture, mySampler, in.uv);
    if (texColor.a < 0.5) { discard; }

    let sun = normalize(camera.sun_dir.xyz);
    let sun_y = sun.y;
    
    var sun_col = vec3<f32>(1.0, 0.95, 0.85);
    var ambient_col = vec3<f32>(0.4, 0.5, 0.7);
    
    if (sun_y < 0.3) {
        sun_col = mix(vec3<f32>(1.0, 0.4, 0.1), sun_col, smoothstep(-0.1, 0.3, sun_y));
        ambient_col = mix(vec3<f32>(0.1, 0.1, 0.2), ambient_col, smoothstep(-0.2, 0.3, sun_y));
    }

    let N = normalize(in.normal);
    let diff = max(dot(N, sun), 0.0);
    
    var shadow = 1.0;
    if (diff > 0.0) {
        shadow = voxel_trace(in.shadow_bias_pos, sun);
        if (shadow > 0.1) {
             shadow *= cloud_shadow(in.world_pos, sun);
        }
    }
    
    let ao = mix(0.5, 1.0, N.y * 0.5 + 0.5);
    let ambient = ambient_col * 0.6 * ao;
    let direct = sun_col * diff * shadow;
    
    let total_light = ambient + direct;
    
    // Fog
    let dist = distance(in.world_pos, camera.camera_pos.xyz);
    let fog_factor = 1.0 - exp(-dist * 0.003);
    let fog_col = mix(ambient_col, vec3<f32>(0.8, 0.8, 0.9), 0.5);
    
    return vec4<f32>(mix(texColor.rgb * total_light, fog_col, fog_factor), 1.0);
}

// --- Sky Shader ---

@vertex
fn skyVertex(@builtin(vertex_index) vertexIndex : u32) -> VertexOutput {
    // Full screen triangle
    var pos = vec2<f32>(0.0);
    if (vertexIndex == 0u) { pos = vec2<f32>(-1.0, -1.0); }
    else if (vertexIndex == 1u) { pos = vec2<f32>(3.0, -1.0); }
    else { pos = vec2<f32>(-1.0, 3.0); }
    
    var out: VertexOutput;
    out.position = vec4<f32>(pos, 0.9999, 1.0); // Far plane
    out.uv = pos * 0.5 + 0.5;
    return out;
}

@fragment
fn skyFragment(in: VertexOutput) -> @location(0) vec4<f32> {
    let ndc = vec4<f32>(in.uv * 2.0 - 1.0, 1.0, 1.0); 
    let h_world = camera.inv_view_proj * ndc;
    let world_pos = h_world.xyz / h_world.w;
    
    let ro = camera.camera_pos.xyz;
    let rd = normalize(world_pos - ro);
    let sun = normalize(camera.sun_dir.xyz);
    
    // Base Sky
    var col = mix(vec3<f32>(0.6, 0.8, 0.95), vec3<f32>(0.2, 0.4, 0.8), rd.y * 0.5 + 0.5);
    
    // Sun
    let sun_dot = max(dot(rd, sun), 0.0);
    col += vec3<f32>(1.0, 0.9, 0.6) * pow(sun_dot, 80.0);
    col += vec3<f32>(1.0, 0.8, 0.4) * pow(sun_dot, 8.0) * 0.2;
    
    // Sunset
    if (sun.y < 0.2) {
        let t = smoothstep(0.2, -0.1, sun.y);
        col = mix(col, vec3<f32>(0.1, 0.05, 0.1), t * 0.8);
        col += vec3<f32>(1.0, 0.4, 0.05) * exp(-abs(rd.y) * 5.0) * t;
    }
    
    // Clouds
    let h_min = 160.0;
    let h_max = 240.0;
    
    if (rd.y > 0.0) {
        let t_min = (h_min - ro.y) / rd.y;
        let t_max = (h_max - ro.y) / rd.y;
        
        let t_start = max(0.0, t_min);
        let t_end = max(0.0, t_max);
        
        if (t_end > t_start) {
             let steps = 12;
             let step_size = (t_end - t_start) / f32(steps);
             var t = t_start;
             
             var total_alpha = 0.0;
             var total_col = vec3<f32>(0.0);
             
             for (var i = 0; i < steps; i++) {
                 let p = ro + rd * t;
                 let den = cloud_density(p);
                 if (den > 0.01) {
                     let shadow = cloud_shadow(p + sun * 5.0, sun);
                     let light = 0.4 + 0.6 * shadow;
                     let cloud_rgb = vec3<f32>(0.95) * light;
                     
                     let a = den * 0.4;
                     total_col += cloud_rgb * a * (1.0 - total_alpha);
                     total_alpha += a;
                     
                     if (total_alpha > 0.98) { break; }
                 }
                 t += step_size;
             }
             
             let horizon_tint = mix(vec3<f32>(1.0), vec3<f32>(1.0, 0.6, 0.3), 1.0 - smoothstep(0.0, 0.3, rd.y));
             col = mix(col, total_col * horizon_tint, total_alpha);
        }
    }
    
    return vec4<f32>(col, 1.0);
}

