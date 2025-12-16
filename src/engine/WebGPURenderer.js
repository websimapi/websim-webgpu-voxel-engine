// ... existing code ...
        this.bindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }, // Instance Buffer Write
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }, // Indirect Buffer
                { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
                { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: {} },
                { binding: 6, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } } // Instance Buffer Read
            ]
        });

        this.pipelineLayout = this.device.createPipelineLayout({
// ... existing code ...
        // Bind Group
        this.bindGroup = this.device.createBindGroup({
            layout: this.bindGroupLayout,
            entries: [
                { binding: 0, resource: { buffer: this.uniformBuffer } },
                { binding: 1, resource: { buffer: this.voxelBuffer } },
                { binding: 2, resource: { buffer: this.instanceBuffer } },
                { binding: 3, resource: { buffer: this.indirectBuffer } },
                { binding: 4, resource: this.sampler },
                { binding: 5, resource: this.texture.createView() },
                { binding: 6, resource: { buffer: this.instanceBuffer } }
            ]
        });
    }

    updateVoxels() {
// ... existing code ...

