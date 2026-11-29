import { buildMarchingCubesTables, EDGE_CORNERS } from './mc-tables.js';

const { edgeTable, triTable } = buildMarchingCubesTables();

/**
 * Marching Cubes sobre uma grade regular.
 *
 * field(x, y, z)    : função implícita F; o interior é F < 0.
 * gradient(x, y, z) : gradiente analítico de F (usado como normal; aponta para fora).
 * bounds            : { minX, maxX, minY, maxY, minZ, maxZ }
 * resolution        : [nx, ny, nz] células por eixo (a grade tem (n+1) vértices por eixo).
 *
 * Os vértices da malha ficam sobre as arestas das células, por interpolação linear:
 *   t = fa / (fa - fb),  p = pa + t (pb - pa).
 * Vértices são compartilhados entre células vizinhas (cache por aresta global).
 */
export function marchingCubes(field, gradient, bounds, resolution) {
    const { minX, maxX, minY, maxY, minZ, maxZ } = bounds;
    const [nx, ny, nz] = resolution;
    const dx = (maxX - minX) / nx;
    const dy = (maxY - minY) / ny;
    const dz = (maxZ - minZ) / nz;

    const sx = nx + 1;
    const sy = ny + 1;
    const sz = nz + 1;
    const index = (i, j, k) => (k * sy + j) * sx + i;

    // Cada vértice da grade é avaliado uma única vez.
    const samples = new Float64Array(sx * sy * sz);
    for (let k = 0; k < sz; k++) {
        for (let j = 0; j < sy; j++) {
            for (let i = 0; i < sx; i++) {
                const value = field(minX + i * dx, minY + j * dy, minZ + k * dz);
                if (!Number.isFinite(value)) {
                    throw new RangeError('A função implícita deve retornar valores finitos.');
                }
                samples[index(i, j, k)] = value;
            }
        }
    }

    const positions = [];
    const normals = [];
    const indices = [];
    const cache = new Map();
    const cornerValue = new Float64Array(8);

    for (let k = 0; k < nz; k++) {
        for (let j = 0; j < ny; j++) {
            for (let i = 0; i < nx; i++) {
                // Caso da célula: bit c = 1 se o canto c está dentro (F < 0).
                let mask = 0;
                for (let c = 0; c < 8; c++) {
                    const value = samples[index(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
                    cornerValue[c] = value;
                    if (value < 0) {
                        mask |= 1 << c;
                    }
                }
                if (edgeTable[mask] === 0) {
                    continue; // célula totalmente dentro ou fora
                }

                const edgeVertex = (e) => {
                    const [a, b] = EDGE_CORNERS[e];
                    const ia = i + (a & 1), ja = j + ((a >> 1) & 1), ka = k + ((a >> 2) & 1);
                    const ib = i + (b & 1), jb = j + ((b >> 1) & 1), kb = k + ((b >> 2) & 1);
                    const diff = a ^ b;
                    const axis = diff === 1 ? 0 : (diff === 2 ? 1 : 2);

                    const key = index(ia, ja, ka) * 3 + axis; // a é sempre o canto de menor índice
                    const cached = cache.get(key);
                    if (cached !== undefined) {
                        return cached;
                    }

                    const fa = cornerValue[a];
                    const fb = cornerValue[b];
                    const t = fa / (fa - fb);

                    const x = minX + (ia + t * (ib - ia)) * dx;
                    const y = minY + (ja + t * (jb - ja)) * dy;
                    const z = minZ + (ka + t * (kb - ka)) * dz;

                    const g = gradient(x, y, z);
                    const length = Math.hypot(g[0], g[1], g[2]) || 1;

                    const id = positions.length / 3;
                    positions.push(x, y, z);
                    normals.push(g[0] / length, g[1] / length, g[2] / length);
                    cache.set(key, id);
                    return id;
                };

                const triangles = triTable[mask];
                for (let t = 0; t < triangles.length; t++) {
                    indices.push(edgeVertex(triangles[t]));
                }
            }
        }
    }

    return {
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
        indices: new Uint32Array(indices),
    };
}