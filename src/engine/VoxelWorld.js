// ... existing code ...
export class VoxelWorld {
    constructor() {
        // Increased world size - Reduced slightly to fit within 128MB storage buffer limit (256^3 * 4B ~ 67MB)
        this.sizeX = 256;
        this.sizeY = 128;
        this.sizeZ = 256;
        this.totalVoxels = this.sizeX * this.sizeY * this.sizeZ;
        
        console.log(`VoxelWorld: Generating world (${this.sizeX}x${this.sizeY}x${this.sizeZ})...`);
// ... existing code ...

