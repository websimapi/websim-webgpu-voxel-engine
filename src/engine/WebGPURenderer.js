// ... existing code ...
    createBuffers() {
        // 1. Camera Uniform
        // Structure: mat4 (64) + vec4 (16) + f32 (4) + vec3 (12) + padding
        // Updated for Sun Dir
        this.uniformBuffer = this.device.createBuffer({
            size: 128, 
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });

        // 2. Voxel Storage (Input for Compute + Fragment Raytracing)
        const voxelDataSize = this.world.totalVoxels * 4; // uint32
        this.voxelBuffer = this.device.createBuffer({
            size: voxelDataSize,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
            mappedAtCreation: true
        });
        new Uint32Array(this.voxelBuffer.getMappedRange()).set(this.world.data);
        this.voxelBuffer.unmap();

        // 3. Instance Buffer (Output of Compute, Input for Vertex)
        // Cap max instances to prevent massive memory usage.
        // 1.5M instances = ~48MB.
        // Note: Check MAX_INSTANCES in shader if you implement clamping there, 
        // or just ensure the buffer is large enough for reasonable views.
        const maxInstances = 2000000; 
        this.instanceBuffer = this.device.createBuffer({
            size: maxInstances * 32, 
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX
        });

        // 4. Indirect Draw Buffer
// ... existing code ...
    createPipelines() {
        const module = this.device.createShaderModule({ code: this.shaderCode });

        // --- Bind Group Layouts ---
        
        // Group 0: Common (Camera)
        this.commonBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }
            ]
        });

        // Group 1: Render Resources (Sampler, Texture, Instances Read, +Voxels Read)
        this.renderBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
                { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
                // Binding 3: Voxels for Raytraced Shadows
                { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }
            ]
        });

        // Group 1: Compute Resources (Voxels, Instances RW, Draw Args)
        // Bindings 3,4,5 to avoid collision with Render Group 1 bindings if they were in same scope
        // Note: Render uses binding 3 for Voxels too, which lines up nicely!
        this.computeBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
            ]
        });

        // --- Pipelines ---
// ... existing code ...
    createBindGroups() {
        this.commonBindGroup = this.device.createBindGroup({
            layout: this.commonBindGroupLayout,
            entries: [
                { binding: 0, resource: { buffer: this.uniformBuffer } }
            ]
        });

        this.renderBindGroup = this.device.createBindGroup({
            layout: this.renderBindGroupLayout,
            entries: [
                { binding: 0, resource: this.sampler },
                { binding: 1, resource: this.texture.createView() },
                { binding: 2, resource: { buffer: this.instanceBuffer } },
                { binding: 3, resource: { buffer: this.voxelBuffer } } // Pass Voxels to Fragment
            ]
        });

        this.computeBindGroup = this.device.createBindGroup({
            layout: this.computeBindGroupLayout,
            entries: [
                { binding: 3, resource: { buffer: this.voxelBuffer } },
                { binding: 4, resource: { buffer: this.instanceBuffer } },
                { binding: 5, resource: { buffer: this.indirectBuffer } }
            ]
        });
    }
// ... existing code ...

