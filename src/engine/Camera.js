import { mat4, vec3 } from 'gl-matrix';

export class Camera {
    constructor(fov, aspect, near, far) {
        this.fov = fov;
        this.aspect = aspect;
        this.near = near;
        this.far = far;

        this.position = vec3.fromValues(10, 50, 10);
        this.rotation = vec3.fromValues(0, 0, 0); // Pitch, Yaw, Roll
        
        this.viewMatrix = mat4.create();
        this.projectionMatrix = mat4.create();
        
        // Sun direction (Dynamic)
        this.sunDir = vec3.fromValues(0.4, 0.7, 0.3);
        vec3.normalize(this.sunDir, this.sunDir);
        
        this.updateProjection();
    }

    updateProjection() {
        mat4.perspective(this.projectionMatrix, this.fov, this.aspect, this.near, this.far);
    }

    updateView() {
        // Clamp pitch
        const maxPitch = Math.PI / 2 - 0.01;
        this.rotation[0] = Math.max(-maxPitch, Math.min(maxPitch, this.rotation[0]));

        const cosPitch = Math.cos(this.rotation[0]);
        const sinPitch = Math.sin(this.rotation[0]);
        const cosYaw = Math.cos(this.rotation[1]);
        const sinYaw = Math.sin(this.rotation[1]);

        // Forward vector
        const forward = vec3.fromValues(
            sinYaw * cosPitch,
            sinPitch,
            cosYaw * cosPitch
        );
        
        const target = vec3.create();
        vec3.add(target, this.position, forward);
        
        mat4.lookAt(this.viewMatrix, this.position, target, [0, 1, 0]);
    }
    
    updateSun(time) {
        // Day/Night cycle
        // Cycle is 120 seconds
        const cycle = 120.0;
        const t = (time % cycle) / cycle; // 0 to 1
        
        // Simple arc
        const angle = t * Math.PI * 2;
        const sunX = Math.cos(angle);
        const sunY = Math.sin(angle);
        
        this.sunDir[0] = sunX;
        this.sunDir[1] = sunY;
        this.sunDir[2] = 0.3; // Slight tilt
        vec3.normalize(this.sunDir, this.sunDir);
    }

    rotate(dx, dy) {
        const sensitivity = 0.002;
        this.rotation[1] -= dx * sensitivity; // Yaw
        this.rotation[0] -= dy * sensitivity; // Pitch
    }
    
    getForward() {
        const cosPitch = Math.cos(this.rotation[0]);
        const sinPitch = Math.sin(this.rotation[0]);
        const cosYaw = Math.cos(this.rotation[1]);
        const sinYaw = Math.sin(this.rotation[1]);
        return vec3.fromValues(sinYaw * cosPitch, sinPitch, cosYaw * cosPitch);
    }
    
    getRight() {
        const cosYaw = Math.cos(this.rotation[1]);
        const sinYaw = Math.sin(this.rotation[1]);
        return vec3.fromValues(cosYaw, 0, -sinYaw);
    }
}

