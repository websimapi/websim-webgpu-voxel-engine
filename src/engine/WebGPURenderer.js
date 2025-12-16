import { mat4 } from 'gl-matrix';

export class WebGPURenderer {
    constructor(canvas, world, camera) {
        this.canvas = canvas;
        this.world = world;
        this.camera = camera;
        this.device = null;
        this.context = null;
        this.format = navigator.gpu ? navigator.gpu.getPreferredCanvasFormat() : 'bgra8unorm';
        
        // Buffers
        this.voxelBuffer = null;
        this.instanceBuffer = null;
        this.indirectBuffer = null;
        this.uniformBuffer = null;
        
        // Pipelines
        this.pipelines = {};
        this.bindGroups = {};
        
        // Render State
        this.depthTexture = null;
        this.instanceCount = 0; // Read from indirect buffer if possible, but for stats we might estimate
    }

    async init() {
        const adapter = await navigator.gpu.requestAdapter({
            powerPreference: 'high-performance'
        });
        if (!adapter) throw new Error("No GPU adapter found.");
        
        this.device = await adapter.requestDevice({
            requiredLimits: {
                maxStorageBufferBindingSize: 256 * 1024 * 1024, // 256MB
                maxComputeWorkgroupStorageSize: 32 * 1024,
            }
        });
        
        this.context = this.canvas.getContext('webgpu');
        this.context.configure({
            device: this.device,
            format: this.format,
            alphaMode: 'premultiplied'
        });

        await this.initResources();
        await this.initPipelines();
        
        // Initial depth buffer
        this.createDepthBuffer();
    }
    
    async initResources() {
        // 1. Textures
        const img = new Image();
        img.src = '/atlas.png';
        await img.decode();
        const bitmap = await createImageBitmap(img);
        
        this.texture = this.device.createTexture({
            size: [bitmap.width, bitmap.height, 1],
            format: 'rgba8unorm',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        });
        
        this.device.queue.copyExternalImageToTexture(
            { source: bitmap },
            { texture: this.texture },
            [bitmap.width, bitmap.height]
        );
        
        this.sampler = this.device.createSampler({
            magFilter: 'nearest',
            minFilter: 'nearest',
            mipmapFilter: 'nearest',
            addressModeU: 'repeat',
            addressModeV: 'repeat'
        });

        // 2. Buffers
        // Voxel Data Buffer (Read Only in Shader, Copy Dst from CPU)
        const voxelByteSize = this.world.totalVoxels * 4; // Uint32
        this.voxelBuffer = this.device.createBuffer({
            size: voxelByteSize,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
            label: 'VoxelBuffer'
        });

        // Instance Buffer (Storage for Compute, Vertex for Render)
        // Est: 512*512 surface * height complexity. 
        // Let's alloc 2 million instances * 32 bytes (vec3 pos + u32 face + u32 type + padding)
        // Struct in WGSL: pos(12) + face(4) + type(4) + pad(12) -> actually alignment rules apply.
        // vec3<f32> is 12 bytes but usually padded to 16 in array.
        // struct Instance { vec3 pos, u32 face, u32 type } -> 16 + 4 + 4 = 24 -> padded to 32?
        // Let's use simplified packing or just standard alignment.
        // vec3 (16 aligned), u32, u32. 
        // WGSL: struct Instance { position: vec3<f32>, face_id: u32, voxel_type: u32 }
        // align(16) size(32).
        const maxInstances = 2000000;
        const instanceStride = 32;
        this.instanceBuffer = this.device.createBuffer({
            size: maxInstances * instanceStride,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, // Read-write in compute, read in vertex (via storage binding)
            label: 'InstanceBuffer'
        });

        // Indirect Draw Buffer
        // 4 u32s: vertex_count, instance_count, first_vertex, first_instance
        this.indirectBuffer = this.device.createBuffer({
            size: 4 * 4,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
            label: 'IndirectBuffer'
        });

        // Uniform Buffer
        // mat4 (64), vec4 pos (16), vec4 sun (16), vec4 size (16) = 112 -> pad to 128 (16 byte alignment usually fine)
        this.uniformBuffer = this.device.createBuffer({
            size: 128,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
    }
    
    createDepthBuffer() {
        if (this.depthTexture) this.depthTexture.destroy();
        this.depthTexture = this.device.createTexture({
            size: [this.canvas.width, this.canvas.height],
            format: 'depth24plus',
            usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
    }

    async initPipelines() {
        const shaderModule = this.device.createShaderModule({
            label: 'Main Shader',
            code: await (await fetch('./src/shaders/main.wgsl')).text()
        });

        this.bindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE | GPUShaderStage.VERTEX, buffer: { type: 'storage' } }, // Instance Buffer
                { binding: 3, visibility: GPUShaderStage.COMPUTE | GPUShaderStage.INDIRECT, buffer: { type: 'storage' } }, // Indirect Buffer
                { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
                { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: {} }
            ]
        });

        this.pipelineLayout = this.device.createPipelineLayout({
            bindGroupLayouts: [this.bindGroupLayout]
        });

        // Compute Pipeline
        this.computePipeline = this.device.createComputePipeline({
            layout: this.pipelineLayout,
            compute: {
                module: shaderModule,
                entryPoint: 'computeMain'
            }
        });

        // Render Pipeline
        this.renderPipeline = this.device.createRenderPipeline({
            layout: this.pipelineLayout,
            vertex: {
                module: shaderModule,
                entryPoint: 'vertexMain'
            },
            fragment: {
                module: shaderModule,
                entryPoint: 'fragmentMain',
                targets: [{
                    format: this.format,
                    blend: {
                        color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                        alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
                    }
                }]
            },
            primitive: {
                topology: 'triangle-list',
                cullMode: 'back'
            },
            depthStencil: {
                depthWriteEnabled: true,
                depthCompare: 'less',
                format: 'depth24plus'
            }
        });

        // Bind Group
        this.bindGroup = this.device.createBindGroup({
            layout: this.bindGroupLayout,
            entries: [
                { binding: 0, resource: { buffer: this.uniformBuffer } },
                { binding: 1, resource: { buffer: this.voxelBuffer } },
                { binding: 2, resource: { buffer: this.instanceBuffer } },
                { binding: 3, resource: { buffer: this.indirectBuffer } },
                { binding: 4, resource: this.sampler },
                { binding: 5, resource: this.texture.createView() }
            ]
        });
    }

    updateVoxels() {
        if (!this.device) return;
        
        // 1. Upload Voxel Data
        this.device.queue.writeBuffer(this.voxelBuffer, 0, this.world.data);

        // 2. Reset Indirect Buffer
        // Vertex Count = 6, Instance Count = 0
        const indirectData = new Uint32Array([6, 0, 0, 0]);
        this.device.queue.writeBuffer(this.indirectBuffer, 0, indirectData);

        // 3. Run Compute Shader to generate instances
        const commandEncoder = this.device.createCommandEncoder();
        const pass = commandEncoder.beginComputePass();
        pass.setPipeline(this.computePipeline);
        pass.setBindGroup(0, this.bindGroup);
        
        // Dispatch threads covering the world size
        const dimX = Math.ceil(this.world.sizeX / 8);
        const dimY = Math.ceil(this.world.sizeY / 8);
        const dimZ = Math.ceil(this.world.sizeZ / 4);
        
        pass.dispatchWorkgroups(dimX, dimY, dimZ);
        pass.end();
        
        this.device.queue.submit([commandEncoder.finish()]);
    }

    render(time) {
        if (!this.device || !this.renderPipeline) return;

        // Update Uniforms
        const uniforms = new Float32Array(32); // 32 floats = 128 bytes
        uniforms.set(this.camera.projectionMatrix, 0); // 0-15 (Proj) - Wait, Shader expects view_proj
        
        // Combine View * Proj
        const vp = mat4.create();
        mat4.multiply(vp, this.camera.projectionMatrix, this.camera.viewMatrix);
        
        uniforms.set(vp, 0); // 0-15
        uniforms.set(this.camera.position, 16); // 16-19
        uniforms.set(this.camera.sunDir, 20); // 20-23
        uniforms.set([this.world.sizeX, this.world.sizeY, this.world.sizeZ, 0], 24); // 24-27

        this.device.queue.writeBuffer(this.uniformBuffer, 0, uniforms);

        const commandEncoder = this.device.createCommandEncoder();
        const pass = commandEncoder.beginRenderPass({
            colorAttachments: [{
                view: this.context.getCurrentTexture().createView(),
                clearValue: { r: 0.6, g: 0.8, b: 1.0, a: 1.0 },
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

        pass.setPipeline(this.renderPipeline);
        pass.setBindGroup(0, this.bindGroup);
        pass.drawIndirect(this.indirectBuffer, 0);
        pass.end();

        this.device.queue.submit([commandEncoder.finish()]);
    }
}

