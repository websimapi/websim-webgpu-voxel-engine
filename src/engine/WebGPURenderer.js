import { mat4, vec3 } from 'gl-matrix';

export class WebGPURenderer {
    constructor(canvas, world, camera) {
        this.canvas = canvas;
        this.world = world;
        this.camera = camera;
        this.adapter = null;
        this.device = null;
        this.context = null;
        
        // Resources
        this.pipeline = null;
        this.computePipeline = null;
        this.bindGroup = null;
        
        this.voxelBuffer = null;
        this.instanceBuffer = null;
        this.indirectBuffer = null;
        this.uniformBuffer = null;
        this.texture = null;
        this.sampler = null;
        this.depthTexture = null;

        this.frameCount = 0;
        this.dirty = true;
    }

    async init() {
        if (!navigator.gpu) throw new Error("No WebGPU support");
        
        this.adapter = await navigator.gpu.requestAdapter({
            powerPreference: "high-performance"
        });
        
        if (!this.adapter) throw new Error("No GPU adapter found");
        
        this.device = await this.adapter.requestDevice();
        this.context = this.canvas.getContext('webgpu');
        
        const format = navigator.gpu.getPreferredCanvasFormat();
        this.context.configure({
            device: this.device,
            format: format,
            alphaMode: 'premultiplied'
        });

        await this.loadResources();
        this.createBuffers();
        await this.createPipelines(format);
        this.createDepthBuffer();
    }

    async loadResources() {
        const img = new Image();
        img.src = '/atlas.png';
        await new Promise(r => img.onload = r);
        
        this.texture = this.device.createTexture({
            size: [img.width, img.height, 1],
            format: 'rgba8unorm',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        });
        
        const imageBitmap = await createImageBitmap(img);
        this.device.queue.copyExternalImageToTexture(
            { source: imageBitmap },
            { texture: this.texture },
            [img.width, img.height]
        );

        this.sampler = this.device.createSampler({
            magFilter: 'nearest',
            minFilter: 'nearest',
            mipmapFilter: 'nearest',
            addressModeU: 'repeat',
            addressModeV: 'repeat'
        });
    }

    createBuffers() {
        // Uniforms: View(16), Proj(16), Pos(4), WorldSize(4), SunDir(4), Time(4) -> 48 floats -> 192 bytes
        this.uniformBuffer = this.device.createBuffer({
            size: 256,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });

        // Voxels (Read Only in Shader)
        this.voxelBuffer = this.device.createBuffer({
            size: this.world.totalVoxels * 4,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
        });

        // Instances (3M max to be safe for large world)
        // Each instance is 32 bytes (8 floats/u32s)
        const maxInstances = 3000000;
        this.instanceBuffer = this.device.createBuffer({
            size: maxInstances * 32,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX
        });

        // Indirect Draw Args
        this.indirectBuffer = this.device.createBuffer({
            size: 16, // 4 u32s
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST
        });
    }

    async createPipelines(format) {
        const shaderCode = await (await fetch('./src/shaders/main.wgsl')).text();
        const shaderModule = this.device.createShaderModule({
            label: "Main Shader",
            code: shaderCode
        });

        // Bind Group Layout
        this.bindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }, // Write
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }, // Indirect
                { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
                { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: {} },
                { binding: 6, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } } // Read
            ]
        });

        this.pipelineLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [this.bindGroupLayout]
        });

        this.computePipeline = this.device.createComputePipeline({
            layout: this.pipelineLayout,
            compute: { module: shaderModule, entryPoint: 'computeMain' }
        });

        this.pipeline = this.device.createRenderPipeline({
            layout: this.pipelineLayout,
            vertex: {
                module: shaderModule,
                entryPoint: 'vertexMain'
            },
            fragment: {
                module: shaderModule,
                entryPoint: 'fragmentMain',
                targets: [{ format: format }]
            },
            primitive: { topology: 'triangle-list', cullMode: 'back' },
            depthStencil: {
                depthWriteEnabled: true,
                depthCompare: 'less',
                format: 'depth24plus'
            }
        });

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

    createDepthBuffer() {
        this.depthTexture = this.device.createTexture({
            size: [this.canvas.width, this.canvas.height],
            format: 'depth24plus',
            usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
    }

    updateVoxels() {
        this.device.queue.writeBuffer(this.voxelBuffer, 0, this.world.data);
        this.dirty = true;
    }

    render(time) {
        if (!this.device || !this.pipeline) return;

        // Update Uniforms
        const uniforms = new Float32Array(48);
        uniforms.set(this.camera.viewMatrix, 0);
        uniforms.set(this.camera.projectionMatrix, 16);
        uniforms.set(this.camera.position, 32);
        // Pad 35
        uniforms.set([this.world.sizeX, this.world.sizeY, this.world.sizeZ, 0], 36);
        uniforms.set([this.camera.sunDir[0], this.camera.sunDir[1], this.camera.sunDir[2], 0], 40);
        uniforms.set([time, 0, 0, 0], 44);

        this.device.queue.writeBuffer(this.uniformBuffer, 0, uniforms);

        const commandEncoder = this.device.createCommandEncoder();

        if (this.dirty) {
            this.dirty = false;
            // Reset indirect args: vertex_count=6, instance_count=0, first_vertex=0, first_instance=0
            this.device.queue.writeBuffer(this.indirectBuffer, 0, new Uint32Array([6, 0, 0, 0]));

            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(this.computePipeline);
            pass.setBindGroup(0, this.bindGroup);
            pass.dispatchWorkgroups(
                Math.ceil(this.world.sizeX / 8),
                Math.ceil(this.world.sizeY / 8),
                Math.ceil(this.world.sizeZ / 4)
            );
            pass.end();
        }

        const pass = commandEncoder.beginRenderPass({
            colorAttachments: [{
                view: this.context.getCurrentTexture().createView(),
                clearValue: { r: 0.5, g: 0.7, b: 0.95, a: 1.0 },
                loadOp: 'clear',
                storeOp: 'store'
            }],
            depthStencilAttachment: {
                view: this.depthTexture.createView(),
                depthClearValue: 1.0,
                depthLoadOp: 'clear',
                depthStoreOp: 'store'
            }
        });

        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.bindGroup);
        pass.drawIndirect(this.indirectBuffer, 0);
        pass.end();

        this.device.queue.submit([commandEncoder.finish()]);
    }
}

