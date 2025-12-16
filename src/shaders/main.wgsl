// ... existing code ...
@group(2) @binding(0) var<storage, read> instances_read: Instances;

// --- Noise & Clouds ---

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
    // Volumetric Slab: 160 -> 240
    let h_min = 160.0;
    let h_max = 240.0;
    
    if (pos.y < h_min || pos.y > h_max) { return 0.0; }

    let time = camera.time;
    // Layered wind movement
    let wind = vec2<f32>(time * 8.0, time * 3.0);
    
    let uv = (pos.xz + wind) * 0.0025;
    var den = fbm(uv);
    
    // Erosion for detail
    let uv2 = (pos.xz + wind * 1.5) * 0.006;
    den -= fbm(uv2) * 0.35;
    
    // Vertical shaping (Soft edges top/bottom)
    let h_mid = (h_min + h_max) * 0.5;
    let h_range = (h_max - h_min) * 0.5;
    let h_norm = (pos.y - h_mid) / h_range;
    let h_fade = 1.0 - h_norm * h_norm;
    
    den *= smoothstep(0.0, 1.0, h_fade);
    
    // Threshold
    return smoothstep(0.35, 0.75, den);
}

// Raymarch clouds for shadowing
fn cloud_shadow(pos: vec3<f32>, sun_dir: vec3<f32>) -> f32 {
    let h_min = 160.0;
    let h_max = 240.0;
    
    if (pos.y > h_max) { return 1.0; }
    if (sun_dir.y <= 0.0) { return 0.0; } // Sun blocked by earth
    
    let t1 = (h_min - pos.y) / sun_dir.y;
    let t2 = (h_max - pos.y) / sun_dir.y;
    
    let t_enter = max(0.0, t1);
    let t_exit = t2;
    
    if (t_exit < t_enter) { return 1.0; }
    
    // Low sample count for shadows is acceptable for soft look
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

fn get_idx(x: u32, y: u32, z: u32) -> u32 {
// ... existing code ...
    return out;
}

fn voxel_trace(start: vec3<f32>, dir: vec3<f32>) -> f32 {
    let s = vec3<f32>(camera.world_size.xyz);
    var p = start;
    let step = dir * 0.5; // Fine step for quality
    
    for (var i = 0; i < 200; i++) {
        p += step;
        if (p.y >= s.y) { return 1.0; } // Exit world top
        if (p.x < 0.0 || p.x >= s.x || p.y < 0.0 || p.z < 0.0 || p.z >= s.z) { continue; }
        
        // Simple hit check
        if (is_solid(u32(p.x), u32(p.y), u32(p.z))) { return 0.0; }
    }
    return 1.0;
}

@fragment
fn fragmentMain(in: VertexOutput) -> @location(0) vec4<f32> {
    var uv_off = vec2<f32>(0.0, 0.0);
// ... existing code ...
    let texColor = textureSample(myTexture, mySampler, in.uv * 0.5 + uv_off);
    if (texColor.a < 0.5) { discard; }

    let sun = normalize(camera.sun_dir);
    
    // Dynamic Sky Colors
    let sun_y = sun.y;
    var sun_col = vec3<f32>(1.0, 0.95, 0.85);
    var ambient_col = vec3<f32>(0.4, 0.5, 0.7);
    
    // Golden Hour / Sunset
    if (sun_y < 0.3) {
        sun_col = mix(vec3<f32>(1.0, 0.4, 0.1), sun_col, smoothstep(-0.1, 0.3, sun_y));
        ambient_col = mix(vec3<f32>(0.1, 0.1, 0.2), ambient_col, smoothstep(-0.2, 0.3, sun_y));
    }

    let N = normalize(in.normal);
    let diff = max(dot(N, sun), 0.0);
    
    var shadow = 1.0;
    if (diff > 0.0) {
        shadow = voxel_trace(in.shadow_bias_pos, sun);
        // Apply cloud shadow if terrain isn't blocking
        if (shadow > 0.1) {
             shadow *= cloud_shadow(in.world_pos, sun);
        }
    }
    
    // Global Illumination / Bounce Light approx
    let ao = mix(0.5, 1.0, N.y * 0.5 + 0.5);
    let ambient = ambient_col * 0.5 * ao;
    let direct = sun_col * diff * shadow;
    
    let total_light = ambient + direct;
    
    // Fog
    let dist = distance(in.world_pos, camera.position);
    let fog_factor = 1.0 - exp(-dist * 0.001);
    let fog_col = mix(ambient_col, vec3<f32>(0.8, 0.8, 0.9), 0.5);
    
    return vec4<f32>(mix(texColor.rgb * total_light, fog_col, fog_factor), 1.0);
}

@fragment
fn skyFragment(in: VertexOutput) -> @location(0) vec4<f32> {
    // Reconstruct world ray
    let ndc = vec4<f32>(in.uv * 2.0 - 1.0, 1.0, 1.0); 
    let h_world = camera.inv_view_proj * ndc;
    let world_pos = h_world.xyz / h_world.w;
    
    let ro = camera.position;
    let rd = normalize(world_pos - ro);
    let sun = normalize(camera.sun_dir);
    
    // Base Sky Gradient
    var col = mix(vec3<f32>(0.6, 0.8, 0.95), vec3<f32>(0.2, 0.4, 0.8), rd.y * 0.5 + 0.5);
    
    // Sun Glare
    let sun_dot = max(dot(rd, sun), 0.0);
    col += vec3<f32>(1.0, 0.9, 0.6) * pow(sun_dot, 80.0);
    col += vec3<f32>(1.0, 0.8, 0.4) * pow(sun_dot, 8.0) * 0.2; // halo
    
    // Sunset modifier
    if (sun.y < 0.2) {
        let t = smoothstep(0.2, -0.1, sun.y);
        col = mix(col, vec3<f32>(0.1, 0.05, 0.1), t * 0.8); // Darken zenith
        // Horizon glow
        col += vec3<f32>(1.0, 0.4, 0.05) * exp(-abs(rd.y) * 5.0) * t;
    }
    
    // Cloud Rendering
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
                     // Self-shadowing
                     let shadow = cloud_shadow(p + sun * 5.0, sun);
                     let light = 0.4 + 0.6 * shadow;
                     let cloud_rgb = vec3<f32>(0.95) * light;
                     
                     // Accumulate
                     let a = den * 0.4;
                     total_col += cloud_rgb * a * (1.0 - total_alpha);
                     total_alpha += a;
                     
                     if (total_alpha > 0.98) { break; }
                 }
                 t += step_size;
             }
             
             // Mix clouds with sky
             // Add a warm tint near horizon
             let horizon_tint = mix(vec3<f32>(1.0), vec3<f32>(1.0, 0.6, 0.3), 1.0 - smoothstep(0.0, 0.3, rd.y));
             col = mix(col, total_col * horizon_tint, total_alpha);
        }
    }
    
    return vec4<f32>(col, 1.0);
}

