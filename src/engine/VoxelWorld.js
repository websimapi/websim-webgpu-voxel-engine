import { vec3 } from "gl-matrix";

export class VoxelWorld {
    constructor() {
        // World size kept within reasonable GPU buffer limits
        this.sizeX = 256;
        this.sizeY = 128;
        this.sizeZ = 256;
        this.totalVoxels = this.sizeX * this.sizeY * this.sizeZ;

        // Flat voxel data: 0 = empty, 1 = grass, 2 = stone, 3 = dirt, 4 = wood, 5 = leaves
        this.voxels = new Uint32Array(this.totalVoxels);

        console.log(`VoxelWorld: Generating world (${this.sizeX}x${this.sizeY}x${this.sizeZ})...`);
        this.generateTerrain();
    }

    index(x, y, z) {
        return x + y * this.sizeX + z * this.sizeX * this.sizeY;
    }

    inBounds(x, y, z) {
        return (
            x >= 0 && x < this.sizeX &&
            y >= 0 && y < this.sizeY &&
            z >= 0 && z < this.sizeZ
        );
    }

    getVoxel(x, y, z) {
        if (!this.inBounds(x, y, z)) return 0;
        return this.voxels[this.index(x, y, z)];
    }

    setVoxel(x, y, z, type) {
        if (!this.inBounds(x, y, z)) return;
        this.voxels[this.index(x, y, z)] = type >>> 0;
    }

    generateTerrain() {
        const sx = this.sizeX;
        const sz = this.sizeZ;
        const maxH = 32;

        for (let z = 0; z < sz; z++) {
            for (let x = 0; x < sx; x++) {
                const nx = x / sx - 0.5;
                const nz = z / sz - 0.5;

                const hBase =
                    12 +
                    Math.sin(nx * Math.PI * 4) * 3 +
                    Math.cos(nz * Math.PI * 3) * 3;

                const hDetail =
                    (Math.sin(nx * 17.3 + nz * 9.7) +
                        Math.sin(nx * 5.1 - nz * 13.9)) * 2;

                let height = Math.floor(hBase + hDetail);
                if (height < 4) height = 4;
                if (height > maxH) height = maxH;

                for (let y = 0; y <= height; y++) {
                    if (y === height) {
                        this.setVoxel(x, y, z, 1); // grass
                    } else if (y >= height - 3) {
                        this.setVoxel(x, y, z, 3); // dirt
                    } else {
                        this.setVoxel(x, y, z, 2); // stone
                    }
                }
            }
        }

        // Simple scattered trees
        for (let z = 8; z < sz - 8; z += 12) {
            for (let x = 8; x < sx - 8; x += 14) {
                const r = (x * 73856093 ^ z * 19349663) & 0xff;
                if (r < 180) continue;

                // Find ground height
                let y = maxH;
                while (y > 1 && this.getVoxel(x, y, z) === 0) y--;
                if (y <= 2) continue;

                const trunkHeight = 4 + (r & 3);
                for (let ty = 1; ty <= trunkHeight; ty++) {
                    this.setVoxel(x, y + ty, z, 4); // wood
                }

                const topY = y + trunkHeight;
                for (let dz = -2; dz <= 2; dz++) {
                    for (let dx = -2; dx <= 2; dx++) {
                        for (let dy = -2; dy <= 2; dy++) {
                            const dist = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
                            if (dist > 4) continue;
                            if (dist === 0 && dy > 0) continue;
                            const lx = x + dx;
                            const ly = topY + dy;
                            const lz = z + dz;
                            if (!this.inBounds(lx, ly, lz)) continue;
                            if (this.getVoxel(lx, ly, lz) === 0) {
                                this.setVoxel(lx, ly, lz, 5); // leaves
                            }
                        }
                    }
                }
            }
        }

        console.log("VoxelWorld: Terrain generation complete.");
    }

    /**
     * Simple DDA raycast through voxel grid.
     * Returns { position: [x,y,z], normal: [nx,ny,nz] } or null.
     */
    raycast(origin, direction, maxDistance = 16) {
        const o = vec3.fromValues(origin[0], origin[1], origin[2]);
        const d = vec3.fromValues(direction[0], direction[1], direction[2]);
        vec3.normalize(d, d);

        let x = Math.floor(o[0]);
        let y = Math.floor(o[1]);
        let z = Math.floor(o[2]);

        const stepX = d[0] > 0 ? 1 : -1;
        const stepY = d[1] > 0 ? 1 : -1;
        const stepZ = d[2] > 0 ? 1 : -1;

        const tDeltaX = d[0] !== 0 ? Math.abs(1 / d[0]) : Number.POSITIVE_INFINITY;
        const tDeltaY = d[1] !== 0 ? Math.abs(1 / d[1]) : Number.POSITIVE_INFINITY;
        const tDeltaZ = d[2] !== 0 ? Math.abs(1 / d[2]) : Number.POSITIVE_INFINITY;

        const nextVoxelBoundary = (coord, step) =>
            step > 0 ? Math.floor(coord) + 1 : Math.floor(coord);

        let tMaxX =
            d[0] !== 0
                ? (nextVoxelBoundary(o[0], stepX) - o[0]) / d[0]
                : Number.POSITIVE_INFINITY;
        let tMaxY =
            d[1] !== 0
                ? (nextVoxelBoundary(o[1], stepY) - o[1]) / d[1]
                : Number.POSITIVE_INFINITY;
        let tMaxZ =
            d[2] !== 0
                ? (nextVoxelBoundary(o[2], stepZ) - o[2]) / d[2]
                : Number.POSITIVE_INFINITY;

        let t = 0;
        let lastStep = [0, 0, 0];

        while (t <= maxDistance) {
            if (!this.inBounds(x, y, z)) {
                return null;
            }

            if (this.getVoxel(x, y, z) !== 0) {
                return {
                    position: [x, y, z],
                    normal: [-lastStep[0], -lastStep[1], -lastStep[2]],
                };
            }

            if (tMaxX < tMaxY) {
                if (tMaxX < tMaxZ) {
                    x += stepX;
                    t = tMaxX;
                    tMaxX += tDeltaX;
                    lastStep = [stepX, 0, 0];
                } else {
                    z += stepZ;
                    t = tMaxZ;
                    tMaxZ += tDeltaZ;
                    lastStep = [0, 0, stepZ];
                }
            } else {
                if (tMaxY < tMaxZ) {
                    y += stepY;
                    t = tMaxY;
                    tMaxY += tDeltaY;
                    lastStep = [0, stepY, 0];
                } else {
                    z += stepZ;
                    t = tMaxZ;
                    tMaxZ += tDeltaZ;
                    lastStep = [0, 0, stepZ];
                }
            }
        }

        return null;
    }
}


