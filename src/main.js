import { VoxelWorld } from './engine/VoxelWorld.js';
import { Input } from './engine/Input.js';
import { WebGPURenderer } from './engine/WebGPURenderer.js';
import { Camera } from './engine/Camera.js';

// DOM Elements
const canvas = document.getElementById('gfx');
const fpsElem = document.getElementById('fps');
const voxelCountElem = document.getElementById('voxel-count');
const drawCountElem = document.getElementById('draw-count');
const initOverlay = document.getElementById('init-overlay');
const statusText = document.getElementById('status-text');

async function init() {
    try {
        // 1. Setup Canvas
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;

        // 2. Init World (Heavy computation)
        statusText.textContent = "Generating Terrain...";
        // Yield to UI to update text
        await new Promise(r => setTimeout(r, 10)); 
        const world = new VoxelWorld();

        // 3. Init Engine
        statusText.textContent = "Initializing Renderer...";
        const camera = new Camera(60, canvas.width / canvas.height, 0.1, 2000);
        const input = new Input();
        const renderer = new WebGPURenderer(canvas, world, camera);
        
        await renderer.init();

        // Hide Loading
        initOverlay.classList.add('hidden');

        // Resize Handling
        const resize = () => {
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;
            camera.aspect = canvas.width / canvas.height;
            camera.updateProjection();
        };
        window.addEventListener('resize', resize);

        // Game Loop
        let lastTime = performance.now();
        let frameCount = 0;
        let lastFpsTime = 0;

        const loop = (time) => {
            const now = time * 0.001; // Seconds
            const dt = Math.min((time - lastTime) * 0.001, 0.1);
            lastTime = time;

            // Update Input
            const inputState = input.update(dt);
            
            // Movement Logic
            const speed = (input.keys && input.keys['ShiftLeft']) ? 25 : 10;
            const rotSpeed = 0.003;
            
            // Camera Rotation
            camera.rotation[1] -= inputState.look.x * rotSpeed;
            camera.rotation[0] -= inputState.look.y * rotSpeed;
            // Clamp Pitch
            camera.rotation[0] = Math.max(-Math.PI/2 + 0.1, Math.min(Math.PI/2 - 0.1, camera.rotation[0]));
            
            // Camera Position (WASD / Joystick)
            const cYaw = Math.cos(camera.rotation[1]);
            const sYaw = Math.sin(camera.rotation[1]);
            
            // WASD maps to: W(z+1), S(z-1), A(x-1), D(x+1) in Input.js logic
            // We want W to move forward (-Z relative to camera)
            // Input.js returns move: [x, 0, z]
            
            const dx = inputState.move[0]; // A/D
            const dz = inputState.move[2]; // W/S (W is +1)
            
            // Forward (W) -> move along -Z vector rotated by yaw
            // Right (D) -> move along +X vector rotated by yaw
            
            // W (+1) should move Forward. 
            // Forward Direction: x = -sYaw, z = -cYaw
            // Right Direction: x = cYaw, z = -sYaw
            
            // Move = Forward * dz + Right * dx
            // x += ( -sYaw * dz + cYaw * dx )
            // z += ( -cYaw * dz - sYaw * dx )
            
            camera.position[0] += (dx * cYaw - dz * sYaw) * speed * dt;
            camera.position[2] += (-dx * sYaw - dz * cYaw) * speed * dt;
            
            // Vertical movement
            if (inputState.jump) camera.position[1] += speed * dt;
            if (inputState.keys['KeyC']) camera.position[1] -= speed * dt;

            camera.updateView();

            // Interactivity (Place/Break)
            if (inputState.break || inputState.place) {
                // Simple raycast vector
                const rPitch = camera.rotation[0];
                const rYaw = camera.rotation[1];
                const dir = [
                    -Math.sin(rYaw) * Math.cos(rPitch),
                    Math.sin(rPitch),
                    -Math.cos(rYaw) * Math.cos(rPitch)
                ];
                
                const hit = world.raycast(camera.position, dir, 8);
                if (hit) {
                    if (inputState.break) {
                        world.setVoxel(hit.position[0], hit.position[1], hit.position[2], 0);
                        renderer.updateVoxels();
                        input.actions.break = false;
                    } else if (inputState.place) {
                        const tgt = [
                            hit.position[0] + hit.normal[0],
                            hit.position[1] + hit.normal[1],
                            hit.position[2] + hit.normal[2]
                        ];
                        // Collision check
                        const dist = Math.hypot(
                            tgt[0] - camera.position[0],
                            tgt[1] - camera.position[1],
                            tgt[2] - camera.position[2]
                        );
                        if (dist > 1.2) {
                            world.setVoxel(tgt[0], tgt[1], tgt[2], 4); // Wood
                            renderer.updateVoxels();
                            input.actions.place = false;
                        }
                    }
                }
            }

            // Render
            renderer.render(now);

            // Stats
            frameCount++;
            if (now - lastFpsTime >= 1.0) {
                fpsElem.textContent = frameCount;
                if (renderer.instanceCount !== undefined) {
                    voxelCountElem.textContent = renderer.instanceCount;
                }
                frameCount = 0;
                lastFpsTime = now;
            }

            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);

    } catch (e) {
        console.error(e);
        statusText.textContent = "Error: " + e.message;
        statusText.style.color = "#ff5555";
    }
}

init();

