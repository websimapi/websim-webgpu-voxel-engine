import { mat4, quat, vec3 } from 'gl-matrix';

export class Camera {
    constructor(canvas) {
        // Center of the new 128x64x128 world
        this.position = vec3.fromValues(64, 40, 64);
        this.quaternion = quat.create();
        // Look slightly down
        quat.rotateX(this.quaternion, this.quaternion, Math.PI / 8);

        this.projectionMatrix = mat4.create();
        this.viewMatrix = mat4.create();
        this.viewProjMatrix = mat4.create();

        this.canvas = canvas;
        this.fov = 60 * Math.PI / 180;
        this.aspect = canvas.width / canvas.height;
        this.near = 0.1;
        this.far = 200.0;

        this.pitch = -0.5;
        this.yaw = 0;
        
        this.updateProjection();
    }

    updateProjection() {
        this.aspect = this.canvas.width / this.canvas.height;
        mat4.perspective(this.projectionMatrix, this.fov, this.aspect, this.near, this.far);
    }

    update(dt) {
        // Reconstruct quaternion from Euler for simpler control (FPS style)
        // Clamp pitch
        this.pitch = Math.max(-Math.PI/2 + 0.1, Math.min(Math.PI/2 - 0.1, this.pitch));

        quat.identity(this.quaternion);
        quat.rotateY(this.quaternion, this.quaternion, this.yaw);
        quat.rotateX(this.quaternion, this.quaternion, this.pitch);

        // Calc View Matrix
        let target = vec3.create();
        vec3.transformQuat(target, [0, 0, -1], this.quaternion);
        vec3.add(target, this.position, target);
        
        mat4.lookAt(this.viewMatrix, this.position, target, [0, 1, 0]);
        mat4.multiply(this.viewProjMatrix, this.projectionMatrix, this.viewMatrix);
    }

    move(x, z, dt) {
        // Forward vector projected on XZ plane
        let forward = vec3.fromValues(0, 0, -1);
        vec3.transformQuat(forward, forward, this.quaternion);
        forward[1] = 0;
        vec3.normalize(forward, forward);

        let right = vec3.fromValues(1, 0, 0);
        vec3.transformQuat(right, right, this.quaternion);
        right[1] = 0;
        vec3.normalize(right, right);

        let moveVec = vec3.create();
        vec3.scale(forward, forward, -z * dt * 10.0); // Speed 10
        vec3.scale(right, right, x * dt * 10.0);
        
        vec3.add(this.position, this.position, moveVec);
        vec3.add(this.position, this.position, right);
    }
    
    moveVertical(dir, dt) {
        this.position[1] += dir * dt * 10.0;
    }

    rotate(dx, dy) {
        const sensitivity = 0.003;
        this.yaw -= dx * sensitivity;
        this.pitch -= dy * sensitivity;
    }
    
    getForwardVector() {
        let fwd = vec3.create();
        vec3.transformQuat(fwd, [0,0,-1], this.quaternion);
        return fwd;
    }
}

