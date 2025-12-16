// ... existing code ...
        // Indirect draw buffer
        // [vertexCount, instanceCount, firstVertex, firstInstance]
        // Using 36 vertices for a full cube, not 6 for a quad
        const indirectData = new Uint32Array([36, 0, 0, 0]); 
        this.indirectBuffer = this.device.createBuffer({
            size: indirectData.byteLength,
            usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
// ... existing code ...

