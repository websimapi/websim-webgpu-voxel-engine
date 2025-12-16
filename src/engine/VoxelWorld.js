import { vec3 } from 'gl-matrix';

export class VoxelWorld {
    constructor(device) {
        this.device = device;
        this.size = 64; // 64x64x64
        this.totalVoxels = this.size * this.size * this.size;
        
        // Data: 0=Air, 1=Grass, 2=Stone, 3=Dirt, 4=Wood
        this.data = new Uint32Array(this.totalVoxels);
        this.generateTerrain();
    }

    generateTerrain() {
        // Simple procedural terrain
        for (let x = 0; x < this.size; x++) {
            for (let z = 0; z < this.size; z++) {
                // Perlin noise replacement (simple sine waves for demo independence)
                const h1 = Math.sin(x * 0.1) * 4;
                const h2 = Math.cos(z * 0.1) * 4;
                const height = Math.floor(16 + h1 + h2);
                
                for (let y = 0; y < this.size; y++) {
                    let idx = x + y * this.size + z * this.size * this.size;
                    
                    if (y < height - 3) this.data[idx] = 2; // Stone
                    else if (y < height) this.data[idx] = 3; // Dirt
                    else if (y === height) this.data[idx] = 1; // Grass
                    else this.data[idx] = 0; // Air
                }
            }
        }

        // Add a tree
        this.addTree(32, 20, 32);
    }

    addTree(bx, by, bz) {
        // Find ground
        let gy = this.size - 1;
        while(gy > 0 && this.getVoxel(bx, gy, bz) === 0) gy--;
        
        // Trunk
        for(let i=1; i<=5; i++) this.setVoxel(bx, gy+i, bz, 4);
        // Leaves (Green Stone for demo as no leaf texture)
        for(let x=-2; x<=2; x++) {
            for(let y=4; y<=6; y++) {
                for(let z=-2; z<=2; z++) {
                    if (Math.abs(x)+Math.abs(y-5)+Math.abs(z) < 4) {
                         this.setVoxel(bx+x, gy+y, bz+z, 1);
                    }
                }
            }
        }
    }

    getVoxel(x, y, z) {
        if (x<0 || y<0 || z<0 || x>=this.size || y>=this.size || z>=this.size) return 0;
        return this.data[x + y * this.size + z * this.size * this.size];
    }

    setVoxel(x, y, z, val) {
        if (x<0 || y<0 || z<0 || x>=this.size || y>=this.size || z>=this.size) return;
        this.data[x + y * this.size + z * this.size * this.size] = val;
    }

    // Raycasting for interaction
    // Returns { position: [x,y,z], normal: [x,y,z], type }
    raycast(origin, dir, maxDist = 10) {
        let x = Math.floor(origin[0]);
        let y = Math.floor(origin[1]);
        let z = Math.floor(origin[2]);

        const stepX = Math.sign(dir[0]);
        const stepY = Math.sign(dir[1]);
        const stepZ = Math.sign(dir[2]);

        const tDeltaX = stepX !== 0 ? 1 / Math.abs(dir[0]) : Infinity;
        const tDeltaY = stepY !== 0 ? 1 / Math.abs(dir[1]) : Infinity;
        const tDeltaZ = stepZ !== 0 ? 1 / Math.abs(dir[2]) : Infinity;

        let tMaxX = stepX > 0 ? (x + 1 - origin[0]) * tDeltaX : (origin[0] - x) * tDeltaX;
        let tMaxY = stepY > 0 ? (y + 1 - origin[1]) * tDeltaY : (origin[1] - y) * tDeltaY;
        let tMaxZ = stepZ > 0 ? (z + 1 - origin[2]) * tDeltaZ : (origin[2] - z) * tDeltaZ;

        let dist = 0;
        let normal = [0, 0, 0];

        while (dist < maxDist) {
            // Check voxel
            const type = this.getVoxel(x, y, z);
            if (type !== 0) {
                return {
                    position: [x, y, z],
                    normal: normal,
                    type: type
                };
            }

            if (tMaxX < tMaxY) {
                if (tMaxX < tMaxZ) {
                    x += stepX;
                    dist = tMaxX;
                    tMaxX += tDeltaX;
                    normal = [-stepX, 0, 0];
                } else {
                    z += stepZ;
                    dist = tMaxZ;
                    tMaxZ += tDeltaZ;
                    normal = [0, 0, -stepZ];
                }
            } else {
                if (tMaxY < tMaxZ) {
                    y += stepY;
                    dist = tMaxY;
                    tMaxY += tDeltaY;
                    normal = [0, -stepY, 0];
                } else {
                    z += stepZ;
                    dist = tMaxZ;
                    tMaxZ += tDeltaZ;
                    normal = [0, 0, -stepZ];
                }
            }
        }
        return null;
    }
}

