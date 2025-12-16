import { vec3 } from 'gl-matrix';

export class VoxelWorld {
    constructor(device) {
        this.device = device;
        // Massive Chunk Rendering: 128x64x128
        // This is 8x larger in X/Z than before.
        this.sizeX = 128;
        this.sizeY = 64;
        this.sizeZ = 128;
        this.totalVoxels = this.sizeX * this.sizeY * this.sizeZ;
        
        // Data: 0=Air, 1=Grass, 2=Stone, 3=Dirt, 4=Wood, 5=Leaves
        this.data = new Uint32Array(this.totalVoxels);
        this.generateTerrain();
    }

    generateTerrain() {
        // Pseudo-random noise function
        const noise = (x, z) => {
            const sin = Math.sin;
            const cos = Math.cos;
            return sin(x * 0.05) * 6 + cos(z * 0.05) * 6 + sin(x * 0.15 + z * 0.05) * 2;
        };

        for (let x = 0; x < this.sizeX; x++) {
            for (let z = 0; z < this.sizeZ; z++) {
                const h = 20 + noise(x, z);
                const height = Math.floor(Math.max(1, Math.min(this.sizeY - 1, h)));
                
                for (let y = 0; y < this.sizeY; y++) {
                    let idx = this.getIndex(x, y, z);
                    
                    if (y === height) this.data[idx] = 1; // Grass
                    else if (y > height - 4 && y < height) this.data[idx] = 3; // Dirt
                    else if (y <= height - 4) this.data[idx] = 2; // Stone
                }

                // Random trees
                if (x > 5 && x < this.sizeX - 5 && z > 5 && z < this.sizeZ - 5) {
                    if (height > 10 && Math.random() < 0.01) {
                        this.addTree(x, height + 1, z);
                    }
                }
            }
        }
    }

    getIndex(x, y, z) {
        return x + y * this.sizeX + z * this.sizeX * this.sizeY;
    }

    addTree(bx, by, bz) {
        // Trunk
        for(let i=0; i<5; i++) this.setVoxel(bx, by+i, bz, 4);
        // Leaves
        for(let x=-2; x<=2; x++) {
            for(let y=3; y<=5; y++) {
                for(let z=-2; z<=2; z++) {
                    if (Math.abs(x) + Math.abs(y-3) + Math.abs(z) < 4) {
                         // Use type 1 (Grass) as leaves since we only have 4 textures in atlas
                         // Ideally we would update atlas, but using grass is a fine placeholder
                         if (this.getVoxel(bx+x, by+y, bz+z) === 0)
                            this.setVoxel(bx+x, by+y, bz+z, 1);
                    }
                }
            }
        }
    }

    getVoxel(x, y, z) {
        if (x<0 || y<0 || z<0 || x>=this.sizeX || y>=this.sizeY || z>=this.sizeZ) return 0;
        return this.data[this.getIndex(x,y,z)];
    }

    setVoxel(x, y, z, val) {
        if (x<0 || y<0 || z<0 || x>=this.sizeX || y>=this.sizeY || z>=this.sizeZ) return;
        this.data[this.getIndex(x,y,z)] = val;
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

