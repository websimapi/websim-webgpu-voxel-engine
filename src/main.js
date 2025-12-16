import { VoxelWorld } from './engine/VoxelWorld.js';
import { WebGPURenderer } from './engine/WebGPURenderer.js';
import { Camera } from './engine/Camera.js';
import { Input } from './engine/Input.js';

async function main() {
    const canvas = document.getElementById('gfx');
    
    // Initialize Systems
    const world = new VoxelWorld();
    const camera = new Camera(canvas);
    const input = new Input(canvas, camera);
    const renderer = new WebGPURenderer(canvas, world, camera);

    try {
        console.log("Main: Starting initialization...");
        if (!navigator.gpu) {
            throw new Error("WebGPU is not supported in this browser.");
        }
        await renderer.init();
        console.log("Main: Initialization successful. Starting loop.");
        document.getElementById('init-overlay').classList.add('hidden');
    } catch (e) {
        document.getElementById('status-text').innerText = "Error: " + e.message;
        console.error("Main: Initialization failed", e);
        return;
    }
    
    // Initial GPU update
    renderer.updateVoxels();

    // Stats
    let lastTime = 0;
    const fpsElem = document.getElementById('fps');
    
    function loop(timestamp) {
        const dt = (timestamp - lastTime) / 1000;
        lastTime = timestamp;
        
        // Input Logic
        const actions = input.update(dt);
        
        // Interaction Logic
        if (actions.break || actions.place) {
            const fwd = camera.getForwardVector();
            const hit = world.raycast(camera.position, fwd, 6);
            
            if (hit) {
                if (actions.break) {
                    world.setVoxel(hit.position[0], hit.position[1], hit.position[2], 0);
                    renderer.updateVoxels(); // Trigger GPU upload
                } else if (actions.place) {
                    // Place adjacent
                    const nx = hit.position[0] + hit.normal[0];
                    const ny = hit.position[1] + hit.normal[1];
                    const nz = hit.position[2] + hit.normal[2];
                    
                    // Don't suffocate self
                    const dist = Math.hypot(nx - camera.position[0], ny - camera.position[1], nz - camera.position[2]);
                    
                    if (dist > 1.5) {
                        world.setVoxel(nx, ny, nz, 2); // Place stone
                        renderer.updateVoxels();
                    }
                }
            }
        }

        camera.update(dt);
        renderer.render(timestamp / 1000);
        
        fpsElem.innerText = Math.round(1/dt);
        
        requestAnimationFrame(loop);
    }
    
    requestAnimationFrame(loop);
    
    // Handle resize
    window.addEventListener('resize', () => {
        const dpr = Math.min(window.devicePixelRatio, 2);
        canvas.width = canvas.clientWidth * dpr;
        canvas.height = canvas.clientHeight * dpr;
        camera.updateProjection();
        renderer.createDepthBuffer(); // Recreate depth buffer on resize
    });
}

main();

