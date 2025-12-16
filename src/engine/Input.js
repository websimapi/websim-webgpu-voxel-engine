import nipplejs from 'nipplejs';

export class Input {
    constructor(canvas, camera) {
        this.keys = {};
        this.camera = camera;
        this.isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
        this.moveInput = { x: 0, z: 0 };
        this.isPointerLocked = false;

        // Desktop
        document.addEventListener('keydown', (e) => this.keys[e.code] = true);
        document.addEventListener('keyup', (e) => this.keys[e.code] = false);
        
        canvas.addEventListener('mousedown', () => {
            if (!this.isPointerLocked && !this.isMobile) {
                canvas.requestPointerLock();
            }
            this.action = "break"; // Default action
        });

        document.addEventListener('pointerlockchange', () => {
            this.isPointerLocked = document.pointerLockElement === canvas;
        });

        document.addEventListener('mousemove', (e) => {
            if (this.isPointerLocked) {
                camera.rotate(e.movementX, e.movementY);
            }
        });

        // Mobile / Touch
        if (this.isMobile) {
            this.setupTouch(canvas);
        }

        this.setupUI();
    }
    
    setupTouch(canvas) {
        // NippleJS for movement
        const zone = document.getElementById('controls-zone');
        const manager = nipplejs.create({
            zone: zone,
            mode: 'static',
            position: { left: '50%', top: '50%' },
            color: 'white'
        });

        manager.on('move', (evt, data) => {
            const angle = data.angle.radian;
            const force = Math.min(data.force, 1.0);
            this.moveInput.x = Math.cos(angle) * force;
            this.moveInput.z = -Math.sin(angle) * force; // Nipple Y is inverted relative to 3D Z
        });

        manager.on('end', () => {
            this.moveInput.x = 0;
            this.moveInput.z = 0;
        });

        // Touch drag for rotation (right side of screen mostly)
        let lastTouchX = 0;
        let lastTouchY = 0;
        
        canvas.addEventListener('touchstart', (e) => {
            const t = e.touches[e.touches.length-1];
            // Ignore if touching controls
            if (t.clientX < 150 && t.clientY > window.innerHeight - 150) return;
            lastTouchX = t.clientX;
            lastTouchY = t.clientY;
        }, {passive: false});

        canvas.addEventListener('touchmove', (e) => {
            const t = e.touches[e.touches.length-1];
            // Ignore if touching controls
            if (t.clientX < 150 && t.clientY > window.innerHeight - 150) return;
            
            e.preventDefault(); // Prevent scroll
            
            const dx = t.clientX - lastTouchX;
            const dy = t.clientY - lastTouchY;
            
            this.camera.rotate(-dx * 2, -dy * 2); // Higher sensitivity for touch
            
            lastTouchX = t.clientX;
            lastTouchY = t.clientY;
        }, {passive: false});
    }
    
    setupUI() {
        this.events = { jump: false, place: false, break: false };
        
        // Mobile UI
        document.getElementById('btn-jump').addEventListener('touchstart', (e) => { e.preventDefault(); this.events.jump = true; });
        document.getElementById('btn-jump').addEventListener('touchend', (e) => { e.preventDefault(); this.events.jump = false; });
        
        document.getElementById('btn-place').addEventListener('touchstart', (e) => { e.preventDefault(); this.events.place = true; });
        document.getElementById('btn-break').addEventListener('touchstart', (e) => { e.preventDefault(); this.events.break = true; });
        
        // Mouse clicks for desktop handled in main loop polling
        document.addEventListener('mousedown', (e) => {
            if(this.isPointerLocked) {
                if(e.button === 0) this.events.break = true;
                if(e.button === 2) this.events.place = true;
            }
        });
        document.addEventListener('mouseup', () => {
            this.events.break = false;
            this.events.place = false;
        });
    }

    update(dt) {
        let x = 0;
        let z = 0;

        // Desktop
        if (this.keys['KeyW']) z += 1;
        if (this.keys['KeyS']) z -= 1;
        if (this.keys['KeyA']) x -= 1;
        if (this.keys['KeyD']) x += 1;
        
        if (this.keys['Space']) this.camera.moveVertical(1, dt);
        if (this.keys['ShiftLeft']) this.camera.moveVertical(-1, dt);
        
        // Mobile Override
        if (this.moveInput.x !== 0 || this.moveInput.z !== 0) {
            x = this.moveInput.x;
            z = this.moveInput.z;
        }
        
        if (this.events.jump) this.camera.moveVertical(1, dt);

        this.camera.move(x, z, dt);
        
        // Return momentary events and clear them
        const result = { ...this.events };
        
        // Don't clear hold events like jump, but clear clicks
        this.events.place = false; 
        this.events.break = false;
        
        return result;
    }
}

