// ... existing code ...
        // Sun direction
        this.sunDir = vec3.fromValues(0.4, 0.7, 0.3);
        vec3.normalize(this.sunDir, this.sunDir);
    }

    updateProjection() {
// ... existing code ...
        mat4.lookAt(this.viewMatrix, this.position, target, [0, 1, 0]);
    }
    
    updateSun(time) {
        // Day/Night cycle
        // Cycle is 300 seconds (5 minutes)
        const cycle = 300.0;
        const t = (time % cycle) / cycle; // 0 to 1
        
        const angle = t * Math.PI * 2;
        // Sun moves in arc
        const sunX = Math.cos(angle);
        const sunY = Math.sin(angle);
        
        this.sunDir[0] = sunX;
        this.sunDir[1] = sunY;
        this.sunDir[2] = 0.3; // Tilt
        vec3.normalize(this.sunDir, this.sunDir);
    }

    rotate(dx, dy) {
        const sensitivity = 0.002;
// ... existing code ...

