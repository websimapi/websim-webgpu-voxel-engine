import nipplejs from 'nipplejs';

export class Input {
    constructor() {
        this.keys = {};
        this.actions = {
            forward: false,
            backward: false,
            left: false,
            right: false,
            jump: false,
            place: false,
            break: false
        };
        
        this.lookDelta = { x: 0, y: 0 };
        this.isLocked = false;
        this.joystick = null;
        this.joystickData = { x: 0, y: 0 };
        
        this.init();
    }

    init() {
        // Keyboard
        window.addEventListener('keydown', (e) => this.keys[e.code] = true);
        window.addEventListener('keyup', (e) => this.keys[e.code] = false);

        // Mouse Look
        document.addEventListener('mousemove', (e) => {
            if (this.isLocked) {
                this.lookDelta.x += e.movementX;
                this.lookDelta.y += e.movementY;
            }
        });

        document.addEventListener('pointerlockchange', () => {
            this.isLocked = !!document.pointerLockElement;
        });

        // Mobile Controls
        this.initMobileControls();
    }

    initMobileControls() {
        const zone = document.getElementById('controls-zone');
        if (zone) {
            this.joystick = nipplejs.create({
                zone: zone,
                mode: 'static',
                position: { left: '50%', top: '50%' },
                color: 'white'
            });

            this.joystick.on('move', (evt, data) => {
                if (data && data.vector) {
                    // NippleJS vector: y is up (positive), x is right
                    // We need: y forward (positive), x right
                    this.joystickData.x = data.vector.x;
                    this.joystickData.y = data.vector.y; 
                }
            });

            this.joystick.on('end', () => {
                this.joystickData.x = 0;
                this.joystickData.y = 0;
            });
        }

        // Action Buttons
        const setupBtn = (id, action) => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.addEventListener('touchstart', (e) => { e.preventDefault(); this.actions[action] = true; });
                btn.addEventListener('touchend', (e) => { e.preventDefault(); this.actions[action] = false; });
                btn.addEventListener('mousedown', (e) => { this.actions[action] = true; });
                btn.addEventListener('mouseup', (e) => { this.actions[action] = false; });
            }
        };

        setupBtn('btn-jump', 'jump');
        setupBtn('btn-place', 'place');
        setupBtn('btn-break', 'break');
    }

    update(dt) {
        let moveX = 0;
        let moveZ = 0;

        // Keyboard (WASD)
        if (this.keys['KeyW'] || this.keys['ArrowUp']) moveZ += 1;
        if (this.keys['KeyS'] || this.keys['ArrowDown']) moveZ -= 1;
        if (this.keys['KeyA'] || this.keys['ArrowLeft']) moveX -= 1;
        if (this.keys['KeyD'] || this.keys['ArrowRight']) moveX += 1;

        // Joystick
        if (this.joystickData.x !== 0 || this.joystickData.y !== 0) {
            moveX += this.joystickData.x;
            moveZ += this.joystickData.y;
        }

        // Normalize movement vector if length > 1
        const len = Math.sqrt(moveX * moveX + moveZ * moveZ);
        if (len > 1) {
            moveX /= len;
            moveZ /= len;
        }

        // Jump
        const jump = this.keys['Space'] || this.actions.jump;

        // Look
        const look = { ...this.lookDelta };
        this.lookDelta = { x: 0, y: 0 };

        return {
            move: [moveX, 0, moveZ],
            look: look,
            jump: jump,
            place: this.actions.place,
            break: this.actions.break
        };
    }
}

