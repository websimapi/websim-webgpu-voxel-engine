import { mat4 } from 'gl-matrix';

export class WebGPURenderer {
    constructor(canvas, world, camera) {
        this.canvas = canvas;
        this.world = world;
        this.camera = camera;
        this.adapter = null;
        this.device = null;
        this.context = null;
        this.format = navigator.gpu ? navigator.gpu.getPreferredCanvasFormat() : 'bgra8unorm';
        
        this.uniformBuffer = null;
        this.voxelBuffer = null;
        this.instanceBuffer = null;
        this.indirectBuffer = null;
        this.depthTexture = null;
        
        this.pipelines = {};
        this.bindGroups = {};
        this.instanceCount = 0;
    }

    async init() {
        if (!navigator.gpu) throw new Error("No WebGPU");
        this.adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
        if (!this.adapter) throw new Error("No Adapter");
        // Request max available limits to prevent out-of-memory errors on mobile
        const maxStorage = this.adapter.limits.maxStorageBufferBindingSize;
        const maxBuffer = this.adapter.limits.maxBufferSize;
        
        console.log(`WebGPU: Max Storage Buffer: ${maxStorage}, Max Buffer: ${maxBuffer}`);
        
        this.device = await this.adapter.requestDevice({
            requiredLimits: {
                maxStorageBufferBindingSize: maxStorage,
                maxBufferSize: maxBuffer
            }
        });
        
        this.context = this.canvas.getContext('webgpu');
        this.context.configure({
            device: this.device,
            format: this.format,
            alphaMode: 'premultiplied'
        });

        await this.loadTexture();
        this.createBuffers();
        await this.createPipelines();
        this.createBindGroups();
        this.createDepthBuffer();
    }
    
    async loadTexture() {
        const img = new Image();
        img.src = '/atlas.png';
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
        });
        
        const source = await createImageBitmap(img);
        this.texture = this.device.createTexture({
            size: [source.width, source.height],
            format: 'rgba8unorm',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        });
        this.device.queue.copyExternalImageToTexture({ source }, { texture: this.texture }, [source.width, source.height]);
        
        this.sampler = this.device.createSampler({
            magFilter: 'nearest',
            minFilter: 'nearest',
            mipmapFilter: 'nearest',
            addressModeU: 'repeat',
            addressModeV: 'repeat'
        });
    }

    createBuffers() {
        // Uniforms: ViewProj, View, Proj, CamPos, SunDir -> aligned 256
        this.uniformBuffer = this.device.createBuffer({
            size: 256,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });

        // Voxels: size * 4 bytes
        const voxelSize = this.world.totalVoxels * 4; 
        this.voxelBuffer = this.device.createBuffer({
            size: voxelSize,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });

        // Instances: Max 2M instances * 32 bytes = 64MB
        this.instanceBuffer = this.device.createBuffer({
            size: 2000000 * 32, 
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_SRC
        });
        
        // Readback buffer for stats
        this.readbackBuffer = this.device.createBuffer({
            size: 4,
            usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
        });

        // Indirect Draw Buffer
        this.indirectBuffer = this.device.createBuffer({
            size: 16, // 4 u32s
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
        });
        
        // Initialize: vert_count=36, inst_count=0, first_vert=0, first_inst=0
        const indirectData = new Uint32Array([36, 0, 0, 0]);
        this.device.queue.writeBuffer(this.indirectBuffer, 0, indirectData);
    }

    createDepthBuffer() {
        if (this.depthTexture) this.depthTexture.destroy();
        this.depthTexture = this.device.createTexture({
            size: [this.canvas.width, this.canvas.height],
            format: 'depth24plus',
            usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
    }

    async createPipelines() {
        const shaderModule = this.device.createShaderModule({
            label: 'Main Shader',
            code: await (await fetch('./src/shaders/main.wgsl')).text()
        });
        
        this.bindGroupLayouts = {};
        
        this.bindGroupLayouts.common = this.device.createBindGroupLayout({
            entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, buffer: { type: 'uniform' }}]
        });

        this.bindGroupLayouts.render = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
                { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
            ]
        });

        this.bindGroupLayouts.compute = this.device.createBindGroupLayout({
            entries: [
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
            ]
        });

        const pipelineLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [this.bindGroupLayouts.common, this.bindGroupLayouts.render]
        });
        
        const computeLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [this.bindGroupLayouts.common, this.bindGroupLayouts.compute]
        });

        this.pipelines.render = this.device.createRenderPipeline({
            layout: pipelineLayout,
            vertex: { module: shaderModule, entryPoint: 'vertexMain' },
            fragment: { module: shaderModule, entryPoint: 'fragmentMain', targets: [{ format: this.format }] },
            primitive: { topology: 'triangle-list', cullMode: 'back' },
            depthStencil: { depthWriteEnabled: true, depthCompare: 'less', format: 'depth24plus' }
        });

        this.pipelines.compute = this.device.createComputePipeline({
            layout: computeLayout,
            compute: { module: shaderModule, entryPoint: 'computeMain' }
        });
    }

    createBindGroups() {
        this.bindGroups.common = this.device.createBindGroup({
            layout: this.bindGroupLayouts.common,
            entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }]
        });

        this.bindGroups.render = this.device.createBindGroup({
            layout: this.bindGroupLayouts.render,
            entries: [
                { binding: 0, resource: this.sampler },
                { binding: 1, resource: this.texture.createView() },
                { binding: 2, resource: { buffer: this.instanceBuffer } }
            ]
        });

        this.bindGroups.compute = this.device.createBindGroup({
            layout: this.bindGroupLayouts.compute,
            entries: [
                { binding: 3, resource: { buffer: this.voxelBuffer } },
                { binding: 4, resource: { buffer: this.instanceBuffer } },
                { binding: 5, resource: { buffer: this.indirectBuffer } }
            ]
        });
    }

    updateVoxels() {
        if(!this.device) return;
        this.device.queue.writeBuffer(this.voxelBuffer, 0, this.world.data);
    }

    render(time) {
        if (!this.device) return;

        // Uniforms
        const viewProj = mat4.create();
        mat4.multiply(viewProj, this.camera.projectionMatrix, this.camera.viewMatrix);
        
        this.device.queue.writeBuffer(this.uniformBuffer, 0, viewProj);
        this.device.queue.writeBuffer(this.uniformBuffer, 64, this.camera.viewMatrix);
        this.device.queue.writeBuffer(this.uniformBuffer, 128, this.camera.projectionMatrix);
        this.device.queue.writeBuffer(this.uniformBuffer, 192, new Float32Array([...this.camera.position, 0]));
        this.device.queue.writeBuffer(this.uniformBuffer, 208, new Float32Array([...this.camera.sunDir, 0]));

        const commandEncoder = this.device.createCommandEncoder();

        // 1. Reset instance count in indirect buffer
        const zero = new Uint32Array([0]);
        this.device.queue.writeBuffer(this.indirectBuffer, 4, zero);

        // 2. Compute Pass
        const compPass = commandEncoder.beginComputePass();
        compPass.setPipeline(this.pipelines.compute);
        compPass.setBindGroup(0, this.bindGroups.common);
        compPass.setBindGroup(1, this.bindGroups.compute);
        compPass.dispatchWorkgroups(
            Math.ceil(this.world.sizeX / 8), 
            Math.ceil(this.world.sizeY / 8), 
            Math.ceil(this.world.sizeZ / 4)
        );
        compPass.end();

        // 3. Render Pass
        const passEncoder = commandEncoder.beginRenderPass({
            colorAttachments: [{
                view: this.context.getCurrentTexture().createView(),
                clearValue: { r: 0.5, g: 0.6, b: 0.8, a: 1.0 },
                loadOp: 'clear',
                storeOp: 'store',
            }],
            depthStencilAttachment: {
                view: this.depthTexture.createView(),
                depthClearValue: 1.0,
                depthLoadOp: 'clear',
                depthStoreOp: 'store',
            },
        });

        passEncoder.setPipeline(this.pipelines.render);
        passEncoder.setBindGroup(0, this.bindGroups.common);
        passEncoder.setBindGroup(1, this.bindGroups.render);
        passEncoder.drawIndirect(this.indirectBuffer, 0);
        passEncoder.end();

        // Optional: Readback stats every now and then
        if (Math.random() < 0.05 && this.readbackBuffer.mapState === 'unmapped') {
           commandEncoder.copyBufferToBuffer(this.indirectBuffer, 4, this.readbackBuffer, 0, 4);
        }

        this.device.queue.submit([commandEncoder.finish()]);

        // Process readback
        if (this.readbackBuffer.mapState === 'unmapped' && Math.random() < 0.05) {
             this.readbackBuffer.mapAsync(GPUMapMode.READ).then(() => {
                 const array = new Uint32Array(this.readbackBuffer.getMappedRange());
                 this.instanceCount = array[0];
                 this.readbackBuffer.unmap();
             });
        }
    }
}

