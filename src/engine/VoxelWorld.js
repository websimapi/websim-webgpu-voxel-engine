// ... existing code ...
export class VoxelWorld {
    constructor(device) {
        this.device = device;
        // Massive Chunk: 384x128x384
        // Increased from 128x64x128. Total voxels: ~18.8 million
        this.sizeX = 384;
        this.sizeY = 128;
        this.sizeZ = 384;
        this.totalVoxels = this.sizeX * this.sizeY * this.sizeZ;
        
        console.log(`VoxelWorld: Generating world (${this.sizeX}x${this.sizeY}x${this.sizeZ})...`);
        // Data: 0=Air, 1=Grass, 2=Stone, 3=Dirt, 4=Wood, 5=Leaves
        this.data = new Uint32Array(this.totalVoxels);
        this.generateTerrain();
    }

    generateTerrain() {
        console.time("TerrainGen");
        // Pre-calculate 2D heightmap to avoid repeating expensive noise in the inner loop
        const heightMap = new Uint8Array(this.sizeX * this.sizeZ);
        
        const noise = (x, z) => {
            // Simple multi-octave noise approximation
            const s = Math.sin;
            const c = Math.cos;
            // Scale coords down for larger features
            const sx = x * 0.02;
            const sz = z * 0.02;
            
            let val = s(sx) * 20 + c(sz) * 20;
            val += s(sx * 2.5 + sz * 1.5) * 10;
            val += s(sx * 5 + sz * 3) * 5;
            return val;
        };
        
        // Generate Heights
        for (let x = 0; x < this.sizeX; x++) {
            for (let z = 0; z < this.sizeZ; z++) {
                const hBase = 40;
                const h = hBase + noise(x, z);
                // Clamp
                heightMap[x + z * this.sizeX] = Math.floor(Math.max(1, Math.min(this.sizeY - 1, h)));
            }
        }

        // Fill Voxels
        let idx = 0;
        // We iterate Y then X/Z for cache coherence if possible, but data is X + Y*SX + Z*SX*SY ? 
        // Logic: getIndex(x,y,z) = x + y*sizeX + z*sizeX*sizeY.
        // So Z is the major axis, then Y, then X.
        // Let's iterate linearly to be fastest.
        
        // Actually, let's stick to X, Z loops and fill columns.
        const strideY = this.sizeX;
        const strideZ = this.sizeX * this.sizeY;
        
        for (let z = 0; z < this.sizeZ; z++) {
            for (let x = 0; x < this.sizeX; x++) {
                const height = heightMap[x + z * this.sizeX];
                
                // Base index for this column (y=0)
                let currentIdx = x + z * strideZ;
                
                for (let y = 0; y < this.sizeY; y++) {
                    if (y == height) this.data[currentIdx] = 1; // Grass
                    else if (y > height - 5 && y < height) this.data[currentIdx] = 3; // Dirt
                    else if (y <= height - 5) this.data[currentIdx] = 2; // Stone
                    // else 0 (Air) - Array is zero initialized
                    
                    currentIdx += strideY;
                }

                // Random Trees
                if (x > 10 && x < this.sizeX - 10 && z > 10 && z < this.sizeZ - 10) {
                     // Check 'hashed' random to be deterministic but fast
                     if (height > 25 && ((x * 31 + z * 17) % 200) === 0) {
                         this.addTree(x, height + 1, z);
                     }
                }
            }
        }
        console.timeEnd("TerrainGen");
    }
// ... existing code ...

