// ... existing code ...
export class Camera {
    constructor(canvas) {
        // Center of the new 384x128x384 world
        this.position = vec3.fromValues(192, 80, 192);
        this.quaternion = quat.create();
        // Look slightly down
// ... existing code ...
        this.fov = 60 * Math.PI / 180;
        this.aspect = canvas.width / canvas.height;
        this.near = 0.1;
        this.far = 800.0; // Increased Draw Distance

        this.pitch = -0.2;
        this.yaw = 0;
        
        this.updateProjection();
    }
// ... existing code ...

