// ... existing code ...
    update(dt) {
        let x = 0;
        let z = 0;

        // Desktop
        if (this.keys['KeyW'] || this.keys['ArrowUp']) z += 1;
        if (this.keys['KeyS'] || this.keys['ArrowDown']) z -= 1;
        if (this.keys['KeyA'] || this.keys['ArrowLeft']) x -= 1;
        if (this.keys['KeyD'] || this.keys['ArrowRight']) x += 1;

        // Normalize
        if (x !== 0 || z !== 0) {
// ... existing code ...

