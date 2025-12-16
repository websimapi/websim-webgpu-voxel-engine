// ... existing code ...
    function loop(timestamp) {
        const dt = Math.min((timestamp - lastTime) / 1000, 0.1); // Cap dt
        lastTime = timestamp;
        
        camera.updateSun(timestamp / 1000); // Pass total time in seconds
        
        // Input Logic
        const actions = input.update(dt);
        
        // Interaction Logic
// ... existing code ...

