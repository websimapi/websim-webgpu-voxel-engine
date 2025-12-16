import { mat4, vec3 } from 'gl-matrix';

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
        // Structure: mat4 (64) + vec4 (16) + f32 (4) + vec3 (12) + padding
        // Updated for Sun Dir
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

        // --- Bind Group Layouts ---
        
        // Group 0: Common (Camera)
        this.commonBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }
            ]
        });

        // Group 1: Render Resources (Sampler, Texture, Instances Read)
        this.renderBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
                { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
            ]
        });

        // Group 1: Compute Resources (Voxels, Instances RW, Draw Args)
        // Bindings 3,4,5 to avoid collision with Render Group 1 bindings if they were in same scope
        this.computeBindGroupLayout = this.device.createBindGroupLayout({
            entries: [
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
            ]
        });

        // --- Pipelines ---

        this.computePipeline = this.device.createComputePipeline({
            layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.commonBindGroupLayout, this.computeBindGroupLayout] }),
            compute: { module, entryPoint: 'computeMain' }
        });

        this.renderPipeline = this.device.createRenderPipeline({
            layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.commonBindGroupLayout, this.renderBindGroupLayout] }),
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
                cullMode: 'none'
            },
            depthStencil: {
                depthWriteEnabled: true,
                depthCompare: 'less',
                format: 'depth24plus'
            },
            multisample: { count: this.sampleCount }
        });

        // Sky Pipeline (Unchanged)
        this.skyPipeline = this.device.createRenderPipeline({
            layout: this.device.createPipelineLayout({ bindGroupLayouts: [] }),
            vertex: {
                module,
                entryPoint: 'skyVertex'
            },
            fragment: {
                module,
                entryPoint: 'skyMainReal',
                targets: [{ format: this.presentationFormat }]
            },
            primitive: {
                topology: 'triangle-list',
            },
            depthStencil: {
                depthWriteEnabled: false,
                depthCompare: 'always',
                format: 'depth24plus'
            },
            multisample: { count: this.sampleCount }
        });
    }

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
                { binding: 2, resource: { buffer: this.instanceBuffer } }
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
    
    updateVoxels() {
        // Re-upload voxel data when world changes
        this.device.queue.writeBuffer(this.voxelBuffer, 0, this.world.data);
    }

    render(time) {
        // 1. Update Uniforms
        const uniformData = new Float32Array(32);
        uniformData.set(this.camera.viewProjMatrix); 
        uniformData.set(this.camera.position, 16); 
        uniformData[20] = time; 
        
        // Sun Dir
        let sun = vec3.fromValues(0.5, 0.8, 0.3);
        vec3.normalize(sun, sun);
        uniformData[24] = sun[0];
        uniformData[25] = sun[1];
        uniformData[26] = sun[2];
        
        this.device.queue.writeBuffer(this.uniformBuffer, 0, uniformData);

        const commandEncoder = this.device.createCommandEncoder();

        // 2. Compute Pass (Culling)
        // Reset instance count in indirect buffer
        const indirectArgs = new Uint32Array([36, 0, 0, 0]); 
        this.device.queue.writeBuffer(this.indirectBuffer, 0, indirectArgs);

        const passEncoder = commandEncoder.beginComputePass();
        passEncoder.setPipeline(this.computePipeline);
        passEncoder.setBindGroup(0, this.commonBindGroup); // Group 0: Camera
        passEncoder.setBindGroup(1, this.computeBindGroup); // Group 1: Compute Resources
        
        passEncoder.dispatchWorkgroups(
            Math.ceil(this.world.sizeX / 8), 
            Math.ceil(this.world.sizeY / 8), 
            Math.ceil(this.world.sizeZ / 4)
        );
        passEncoder.end();

        // 3. Render Pass
        const renderPassDescriptor = {
            colorAttachments: [{
                view: this.msaaTexture.createView(),
                resolveTarget: this.context.getCurrentTexture().createView(),
                clearValue: { r: 0.7, g: 0.8, b: 0.9, a: 1.0 },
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
        
        // Draw Sky Background
        renderPass.setPipeline(this.skyPipeline);
        renderPass.draw(3); 

        // Draw Voxels
        renderPass.setPipeline(this.renderPipeline);
        renderPass.setBindGroup(0, this.commonBindGroup); // Group 0: Camera
        renderPass.setBindGroup(1, this.renderBindGroup); // Group 1: Render Resources
        renderPass.drawIndirect(this.indirectBuffer, 0);
        
        renderPass.end();

        this.device.queue.submit([commandEncoder.finish()]);
    }
}

