// ... existing code ...
        this.bindGroupLayouts.render = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
                { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
                { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }
            ]
        });

        this.bindGroupLayouts.compute = this.device.createBindGroupLayout({
// ... existing code ...
        this.bindGroups.render = this.device.createBindGroup({
            layout: this.bindGroupLayouts.render,
            entries: [
                { binding: 0, resource: this.sampler },
                { binding: 1, resource: this.texture.createView() },
                { binding: 2, resource: { buffer: this.instanceBuffer } },
                { binding: 3, resource: { buffer: this.voxelBuffer } }
            ]
        });

        this.bindGroups.compute = this.device.createBindGroup({
// ... existing code ...

