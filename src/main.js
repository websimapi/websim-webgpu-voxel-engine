// ... existing code ...
    // Resize handling
    const resize = () => {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        camera.aspect = canvas.width / canvas.height;
        camera.updateProjection();
    };
    window.addEventListener('resize', resize);
    resize();

    // Init Engine Components
// ... existing code ...

