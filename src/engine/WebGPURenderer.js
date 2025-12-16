// ... existing code ...
    createDepthBuffer() {
        if (this.depthTexture) this.depthTexture.destroy();
        this.depthTexture = this.device.createTexture({
            size: [this.canvas.width, this.canvas.height],
            format: 'depth24plus',
            usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
    }

    updateVoxels() {
        this.device.queue.writeBuffer(this.voxelBuffer, 0, this.world.data);
// ... existing code ...
    render(time) {
        if (!this.device || !this.pipeline) return;

        // Resize depth buffer if needed
        if (this.canvas.width !== this.depthTexture.width || this.canvas.height !== this.depthTexture.height) {
            this.createDepthBuffer();
        }

        // Calc InvViewProj
        const viewProj = mat4.create();
// ... existing code ...

