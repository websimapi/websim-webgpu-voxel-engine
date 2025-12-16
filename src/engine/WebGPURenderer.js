import { mat4 } from 'gl-matrix';

export class WebGPURenderer {
    constructor(canvas, world, camera) {
        this.canvas = canvas;
        this.world = world;
        this.camera = camera;
        this.sampleCount = 4; // MSAA
    }

    async init() {
        console.log("Renderer: Initializing WebGPU...");
        if (!navigator.gpu) throw new Error("WebGPU not supported");
        
        console.log("Renderer: Requesting Adapter...");
        this.adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
        if (!this.adapter) throw new Error("No WebGPU Adapter found.");
        
        console.log("Renderer: Requesting Device...");
        this.device = await this.adapter.requestDevice();
        console.log("Renderer: Device acquired.");
        this.context = this.canvas.getContext('webgpu');
        
        const format = navigator.gpu.getPreferredCanvasFormat();
        
        // Handle Retina
        const dpr = Math.min(window.devicePixelRatio, 2);
        this.canvas.width = this.canvas.clientWidth * dpr;
        this.canvas.height = this.canvas.clientHeight * dpr;

        this.context.configure({
            device: this.device,
            format: format,
            alphaMode: 'opaque',
        });

        this.presentationFormat = format;

        await this.loadResources();
        this.createPipelines();
        this.createBuffers();
        this.createBindGroups();
        console.log("Renderer: Initialization complete.");
    }
    
    async loadResources() {
        console.log("Renderer: Loading resources...");
        
        // Fetch shader
        console.log("Renderer: Fetching shader code...");
        try {
            const response = await fetch('./src/shaders/main.wgsl');
            if (!response.ok) throw new Error(`Failed to fetch shader: ${response.statusText}`);
            this.shaderCode = await response.text();
            console.log("Renderer: Shader code loaded.");
        } catch (e) {
            console.error("Renderer: Shader fetch failed", e);
            throw e;
        }

        // Load Atlas
        console.log("Renderer: Loading texture atlas...");
        const img = new Image();
        img.src = 'atlas.png';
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
    }

    createBuffers() {
        // 1. Camera Uniform
        // Structure: mat4 (64) + vec4 (16) + f32 (4) + padding
        // Using 128 bytes to ensure alignment and space
        this.uniformBuffer = this.device.createBuffer({
            size: 128, 
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });

        // 2. Voxel Storage (Input for Compute)
        const voxelDataSize = this.world.totalVoxels * 4; // uint32
        this.voxelBuffer = this.device.createBuffer({
            size: voxelDataSize,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
            mappedAtCreation: true
        });
        new Uint32Array(this.voxelBuffer.getMappedRange()).set(this.world.data);
        this.voxelBuffer.unmap();

        // 3. Instance Buffer (Output of Compute, Input for Vertex)
        // Max possible instances = total voxels
        this.instanceBuffer = this.device.createBuffer({
            size: this.world.totalVoxels * 32, // Struct Instance size ~ 32 bytes
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX // Used as storage in Compute, Vertex in Render
        });

        // 4. Indirect Draw Buffer
        this.indirectBuffer = this.device.createBuffer({
            size: 16, // 4 * uint32
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
        });
        
        // Depth Buffer
        this.createDepthBuffer();
    }
    
    createDepthBuffer() {
        this.depthTexture = this.device.createTexture({
            size: [this.canvas.width, this.canvas.height],
            format: 'depth24plus',
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
            sampleCount: this.sampleCount
        });
        
        this.msaaTexture = this.device.createTexture({
            size: [this.canvas.width, this.canvas.height],
            format: this.presentationFormat,
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
            sampleCount: this.sampleCount
        });
    }

    createPipelines() {
        const module = this.device.createShaderModule({ code: this.shaderCode });

        // --- Compute Pipeline ---
        this.computeBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } }, // voxels
                { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }, // instances_rw
                { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }  // draw_args
            ]
        });

        // Compute shader uses @group(1), so we need a layout that accommodates that.
        // We use an empty layout for group(0).
        const emptyLayout = this.device.createBindGroupLayout({ entries: [] });

        this.computePipeline = this.device.createComputePipeline({
            layout: this.device.createPipelineLayout({ bindGroupLayouts: [emptyLayout, this.computeBindGroupLayout] }),
            compute: { module, entryPoint: 'computeMain' }
        });

        // --- Render Pipeline ---
        this.renderBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
                { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {} },
                { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } } // instances_read
            ]
        });

        this.renderPipeline = this.device.createRenderPipeline({
            layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.renderBindGroupLayout] }),
            vertex: {
                module,
                entryPoint: 'vertexMain'
            },
            fragment: {
                module,
                entryPoint: 'fragmentMain',
                targets: [{ format: this.presentationFormat }]
            },
            primitive: {
                topology: 'triangle-list',
                cullMode: 'none' // Disabled culling to prevent winding order issues during debug
            },
            depthStencil: {
                depthWriteEnabled: true,
                depthCompare: 'less',
                format: 'depth24plus'
            },
            multisample: { count: this.sampleCount }
        });
    }

    createBindGroups() {
        this.computeBindGroup = this.device.createBindGroup({
            layout: this.computeBindGroupLayout,
            entries: [
                { binding: 0, resource: { buffer: this.voxelBuffer } },
                { binding: 1, resource: { buffer: this.instanceBuffer } },
                { binding: 2, resource: { buffer: this.indirectBuffer } }
            ]
        });

        this.renderBindGroup = this.device.createBindGroup({
            layout: this.renderBindGroupLayout,
            entries: [
                { binding: 0, resource: { buffer: this.uniformBuffer } },
                { binding: 1, resource: this.sampler },
                { binding: 2, resource: this.texture.createView() },
                { binding: 3, resource: { buffer: this.instanceBuffer } }
            ]
        });
    }
    
    updateVoxels() {
        // Re-upload voxel data when world changes
        this.device.queue.writeBuffer(this.voxelBuffer, 0, this.world.data);
    }

    render(time) {
        // 1. Update Uniforms
        // Using 32 floats (128 bytes) to match buffer size
        const uniformData = new Float32Array(32);
        
        // view_proj at offset 0 (0-64 bytes)
        uniformData.set(this.camera.viewProjMatrix); 
        
        // camera_pos at offset 64 (indices 16, 17, 18 for x,y,z). 
        // Index 19 corresponds to w component, used as padding here.
        uniformData.set(this.camera.position, 16); 
        
        // time at offset 80 bytes. 
        // 80 bytes / 4 bytes per float = index 20.
        uniformData[20] = time; 
        
        this.device.queue.writeBuffer(this.uniformBuffer, 0, uniformData);

        const commandEncoder = this.device.createCommandEncoder();

        // 2. Compute Pass (Culling)
        // Reset instance count in indirect buffer
        const resetBuffer = new Uint32Array([36, 0, 0, 0]); // VertexCount (36), InstanceCount (0), ...
        this.device.queue.writeBuffer(this.indirectBuffer, 0, resetBuffer);

        const passEncoder = commandEncoder.beginComputePass();
        passEncoder.setPipeline(this.computePipeline);
        // Compute shader uses @group(1)
        passEncoder.setBindGroup(1, this.computeBindGroup);
        // Dispatch enough workgroups to cover world (Size/8)
        passEncoder.dispatchWorkgroups(this.world.size / 8, this.world.size / 8, this.world.size / 4);
        passEncoder.end();

        // 3. Render Pass
        const renderPassDescriptor = {
            colorAttachments: [{
                view: this.msaaTexture.createView(),
                resolveTarget: this.context.getCurrentTexture().createView(),
                clearValue: { r: 0.07, g: 0.07, b: 0.07, a: 1.0 },
                loadOp: 'clear',
                storeOp: 'discard'
            }],
            depthStencilAttachment: {
                view: this.depthTexture.createView(),
                depthClearValue: 1.0,
                depthLoadOp: 'clear',
                depthStoreOp: 'discard'
            }
        };

        const renderPass = commandEncoder.beginRenderPass(renderPassDescriptor);
        renderPass.setPipeline(this.renderPipeline);
        // Render shader uses @group(0)
        renderPass.setBindGroup(0, this.renderBindGroup);
        renderPass.drawIndirect(this.indirectBuffer, 0);
        renderPass.end();

        this.device.queue.submit([commandEncoder.finish()]);
    }
}

