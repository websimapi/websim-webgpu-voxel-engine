import { VoxelWorld } from './engine/VoxelWorld.js';
import { WebGPURenderer } from './engine/WebGPURenderer.js';
import { Camera } from './engine/Camera.js';
import { Input } from './engine/Input.js';
import { vec3 } from 'gl-matrix';

async function main() {
    const canvas = document.getElementById('gfx');
    const statusText = document.getElementById('status-text');
    const debugFps = document.getElementById('fps');
    const debugVoxels = document.getElementById('voxel-count');
    
    // Resize handling
    const resize = () => {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', resize);
    resize();

    // Init Engine Components
    const world = new VoxelWorld();
    debugVoxels.innerText = world.totalVoxels.toLocaleString();

    const camera = new Camera(Math.PI / 3, canvas.width / canvas.height, 0.1, 1000.0);
    const input = new Input();
    const renderer = new WebGPURenderer(canvas, world, camera);

    try {
        await renderer.init();
        
        document.getElementById('init-overlay').classList.add('hidden');
        setTimeout(() => document.getElementById('init-overlay').remove(), 500);
        
        console.log("Main: Initialization successful. Starting loop.");
    } catch (e) {
        console.error(e);
        statusText.innerText = "Error: " + e.message;
        statusText.style.color = "red";
        return;
    }

    // Interaction State
    canvas.addEventListener('mousedown', (e) => {
        if (!document.pointerLockElement && e.button === 0) {
            canvas.requestPointerLock();
        } else if (document.pointerLockElement) {
            handleInteraction(true); // Left click (break)
        }
    });
    
    // Right click
    canvas.addEventListener('mouseup', (e) => {
        if (document.pointerLockElement && e.button === 2) {
            handleInteraction(false); // Right click (place)
        }
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    function handleInteraction(isBreak) {
        const forward = camera.getForward();
        const hit = world.raycast(camera.position, forward, 8.0);
        
        if (hit) {
            if (isBreak) {
                world.setVoxel(hit.position[0], hit.position[1], hit.position[2], 0);
                renderer.updateVoxels();
            } else {
                // Place
                const p = hit.position;
                const n = hit.normal;
                const newPos = [p[0] + n[0], p[1] + n[1], p[2] + n[2]];
                // Check if space occupied by player? (Simplified: no check for now)
                world.setVoxel(newPos[0], newPos[1], newPos[2], 3); // Dirt
                renderer.updateVoxels();
            }
        }
    }

    let lastTime = 0;
    let frames = 0;
    let timeAccum = 0;
    
    // Physics / Movement variables
    const velocity = vec3.create();
    const speed = 15.0;
    const gravity = 30.0;
    const jumpForce = 12.0;

    function loop(timestamp) {
        const dt = Math.min((timestamp - lastTime) / 1000, 0.1); // Cap dt
        lastTime = timestamp;
        
        // FPS Counter
        frames++;
        timeAccum += dt;
        if (timeAccum >= 1.0) {
            debugFps.innerText = frames;
            frames = 0;
            timeAccum = 0;
        }

        camera.updateSun(timestamp / 1000); 

        // Input Logic
        const actions = input.update(dt);
        
        // Camera Look
        camera.rotate(actions.look.x, actions.look.y);
        
        // Movement Logic (Spectator/Fly-like for now, collisions are complex)
        // Let's implement simple flying "no-clip" style for smoothness, 
        // or a very basic grounded check if we want realism.
        // User asked for "WASD working", usually implies walking.
        // Let's do a simple movement relative to camera yaw.
        
        const fwd = camera.getForward();
        const right = camera.getRight();
        
        // Flatten vectors for walking
        const fwdFlat = vec3.fromValues(fwd[0], 0, fwd[2]);
        vec3.normalize(fwdFlat, fwdFlat);
        
        const moveDir = vec3.create();
        vec3.scaleAndAdd(moveDir, moveDir, fwdFlat, actions.move[2]); // W/S
        vec3.scaleAndAdd(moveDir, moveDir, right, actions.move[0]);   // A/D
        
        if (vec3.length(moveDir) > 0) vec3.normalize(moveDir, moveDir);
        
        // Simple Physics Update
        const pos = camera.position;
        
        // Update Velocity
        // Apply friction
        velocity[0] *= 0.9;
        velocity[2] *= 0.9;
        
        // Apply input accel
        vec3.scaleAndAdd(velocity, velocity, moveDir, speed * dt * 5.0);
        
        // Gravity (only if not flying mode)
        // Checking for ground
        const footY = pos[1] - 1.6; // Eye height
        
        // Very basic ground check
        // Check voxel below
        const groundCheck = world.getVoxel(Math.floor(pos[0]), Math.floor(footY - 0.1), Math.floor(pos[2]));
        const onGround = (groundCheck !== 0) && (velocity[1] <= 0);

        if (onGround) {
            velocity[1] = 0;
            // Snap to grid top? simplified
            // pos[1] = Math.floor(footY) + 1 + 1.6;
            
            if (actions.jump) {
                velocity[1] = jumpForce;
            }
        } else {
            // Air drag / Gravity
            velocity[1] -= gravity * dt;
        }

        // Apply Velocity
        const dMove = vec3.create();
        vec3.scale(dMove, velocity, dt);
        
        // Collision Detection (Naive)
        const nextPos = vec3.clone(pos);
        vec3.add(nextPos, nextPos, dMove);
        
        // Check if nextPos is inside a block
        // If so, revert?
        // For robustness in this quick fix, let's just do no-clip if Shift is held, or simple collision
        // Let's use simple collision:
        if (world.getVoxel(Math.floor(nextPos[0]), Math.floor(nextPos[1]), Math.floor(nextPos[2])) === 0) {
            vec3.copy(camera.position, nextPos);
        } else {
            // Hit something, stop
            vec3.set(velocity, 0, 0, 0);
            
            // Try sliding (only X or only Z)
            if (world.getVoxel(Math.floor(pos[0] + dMove[0]), Math.floor(pos[1]), Math.floor(pos[2])) === 0) {
                 camera.position[0] += dMove[0];
            } else if (world.getVoxel(Math.floor(pos[0]), Math.floor(pos[1]), Math.floor(pos[2] + dMove[2])) === 0) {
                 camera.position[2] += dMove[2];
            }
            
            // Allow Y movement if valid
             if (world.getVoxel(Math.floor(pos[0]), Math.floor(pos[1] + dMove[1]), Math.floor(pos[2])) === 0) {
                 camera.position[1] += dMove[1];
            }
        }

        // World Bounds Check
        if (camera.position[1] < -10) camera.position[1] = 100; // Reset if fall

        camera.updateView();
        
        // Handle Mobile Actions
        if (actions.break) handleInteraction(true);
        if (actions.place) handleInteraction(false);

        renderer.render(timestamp / 1000);
        requestAnimationFrame(loop);
    }
    
    requestAnimationFrame(loop);
}

main();

