/*
 * Extração de isosuperfície F(x,y,z) = 0 em grade regular 3D.
 *
 * Cada célula cúbica (8 vértices) é classificada pelos sinais de F nos seus
 * vértices (dentro: F < 0) e a superfície é obtida por interpolação linear
 * nas arestas que cruzam o valor 0. Para a triangulação dos casos, cada cubo
 * é decomposto em 6 tetraedros que compartilham a diagonal 0-6 (variante
 * "marching tetrahedra" do marching cubes): cada tetraedro tem apenas
 * 2^4 = 16 casos, sem ambiguidades, e os tetraedros vizinhos compartilham as
 * mesmas faces, então a malha resultante é fechada e sem buracos.
 *
 *  Vértices do cubo (bit = índice do vértice):
 *      7-------6
 *     /|      /|        0:(0,0,0) 1:(1,0,0) 2:(1,1,0) 3:(0,1,0)
 *    4-------5 |        4:(0,0,1) 5:(1,0,1) 6:(1,1,1) 7:(0,1,1)
 *    | 3-----|-2        (y é o eixo vertical)
 *    |/      |/
 *    0-------1
 *
 *  Casos de um tetraedro (n = número de vértices dentro):
 *    n = 0 ou 4 : sem superfície
 *    n = 1 ou 3 : 1 triângulo (3 arestas que saem do vértice isolado)
 *    n = 2      : 1 quadrilátero (4 arestas) = 2 triângulos
 */

const CORNERS = [
    [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
    [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
];

const TETRAHEDRA = [
    [0, 5, 1, 6],
    [0, 1, 2, 6],
    [0, 2, 3, 6],
    [0, 3, 7, 6],
    [0, 7, 4, 6],
    [0, 4, 5, 6],
];

/**
 * @param {(x,y,z)=>number} field   função implícita F
 * @param {(x,y,z)=>number[]} gradient  gradiente de F (usado nas normais)
 * @param {{minX,maxX,minY,maxY,minZ,maxZ}} bounds
 * @param {[number,number,number]} resolution  número de células em x, y, z
 * @returns {{positions: Float32Array, normals: Float32Array, indices: Uint32Array}}
 */
export function marchingCubes(field, gradient, bounds, resolution) {
    const { minX, maxX, minY, maxY, minZ, maxZ } = bounds;
    const [nx, ny, nz] = resolution;
    const sx = nx + 1;
    const sy = ny + 1;
    const sz = nz + 1;

    const px = (i) => minX + (i * (maxX - minX)) / nx;
    const py = (j) => minY + (j * (maxY - minY)) / ny;
    const pz = (k) => minZ + (k * (maxZ - minZ)) / nz;
    const gridIndex = (i, j, k) => i + sx * (j + sy * k);

    // 1) Avalia F uma única vez em cada vértice da grade.
    const samples = new Float64Array(sx * sy * sz);
    for (let k = 0; k < sz; k++) {
        for (let j = 0; j < sy; j++) {
            for (let i = 0; i < sx; i++) {
                samples[gridIndex(i, j, k)] = field(px(i), py(j), pz(k));
            }
        }
    }

    const positions = [];
    const normals = [];
    const indices = [];
    const edgeVertex = new Map(); // aresta da grade -> índice do vértice gerado
    const total = sx * sy * sz;

    // Vértice sobre a aresta (a, b) da grade, por interpolação linear.
    function crossing(ga, gb, pa, pb, fa, fb) {
        const key = ga < gb ? ga * total + gb : gb * total + ga;
        let id = edgeVertex.get(key);
        if (id !== undefined) {
            return id;
        }
        const t = fa / (fa - fb);
        const x = pa[0] + t * (pb[0] - pa[0]);
        const y = pa[1] + t * (pb[1] - pa[1]);
        const z = pa[2] + t * (pb[2] - pa[2]);
        const g = gradient(x, y, z);
        const len = Math.hypot(g[0], g[1], g[2]) || 1;

        id = positions.length / 4;
        positions.push(x, y, z, 1);
        normals.push(g[0] / len, g[1] / len, g[2] / len, 0);
        edgeVertex.set(key, id);
        return id;
    }

    // Emite um triângulo com a orientação alinhada ao gradiente (aponta para
    // fora, onde F cresce), independentemente da ordem dos vértices.
    function emit(a, b, c) {
        const ax = positions[a * 4], ay = positions[a * 4 + 1], az = positions[a * 4 + 2];
        const e1 = [positions[b * 4] - ax, positions[b * 4 + 1] - ay, positions[b * 4 + 2] - az];
        const e2 = [positions[c * 4] - ax, positions[c * 4 + 1] - ay, positions[c * 4 + 2] - az];
        const nxg = e1[1] * e2[2] - e1[2] * e2[1];
        const nyg = e1[2] * e2[0] - e1[0] * e2[2];
        const nzg = e1[0] * e2[1] - e1[1] * e2[0];
        const dot = nxg * (normals[a * 4] + normals[b * 4] + normals[c * 4])
            + nyg * (normals[a * 4 + 1] + normals[b * 4 + 1] + normals[c * 4 + 1])
            + nzg * (normals[a * 4 + 2] + normals[b * 4 + 2] + normals[c * 4 + 2]);
        if (dot < 0) {
            indices.push(a, c, b);
        } else {
            indices.push(a, b, c);
        }
    }

    const g = new Array(8);
    const f = new Array(8);
    const p = new Array(8);

    // 2) Percorre as células, classifica e triangula.
    for (let k = 0; k < nz; k++) {
        for (let j = 0; j < ny; j++) {
            for (let i = 0; i < nx; i++) {
                let inside = 0;
                for (let c = 0; c < 8; c++) {
                    const [ox, oy, oz] = CORNERS[c];
                    g[c] = gridIndex(i + ox, j + oy, k + oz);
                    f[c] = samples[g[c]];
                    if (f[c] < 0) {
                        inside++;
                    }
                }
                if (inside === 0 || inside === 8) {
                    continue; // célula totalmente fora ou dentro
                }
                for (let c = 0; c < 8; c++) {
                    p[c] = [px(i + CORNERS[c][0]), py(j + CORNERS[c][1]), pz(k + CORNERS[c][2])];
                }

                for (const tet of TETRAHEDRA) {
                    const ins = tet.filter((c) => f[c] < 0);
                    const out = tet.filter((c) => f[c] >= 0);
                    const edge = (a, b) => crossing(g[a], g[b], p[a], p[b], f[a], f[b]);

                    if (ins.length === 1) {
                        emit(edge(ins[0], out[0]), edge(ins[0], out[1]), edge(ins[0], out[2]));
                    } else if (ins.length === 3) {
                        emit(edge(out[0], ins[0]), edge(out[0], ins[1]), edge(out[0], ins[2]));
                    } else if (ins.length === 2) {
                        const e0 = edge(ins[0], out[0]);
                        const e1 = edge(ins[0], out[1]);
                        const e2 = edge(ins[1], out[1]);
                        const e3 = edge(ins[1], out[0]);
                        emit(e0, e1, e2);
                        emit(e0, e2, e3);
                    }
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

/* ------------------------------------------------------------------ */
/* A mesa: F(x,y,z) = max(x² + z² - 0.36 - 2.5(y-0.8)², -y, y - 1.6)  */
/* ------------------------------------------------------------------ */

export function tableField(x, y, z) {
    return Math.max(
        x * x + z * z - 0.36 - 2.5 * (y - 0.8) * (y - 0.8),
        -y,
        y - 1.6,
    );
}

/**
 * Gradiente de F: o de cada termo do max, escolhendo o termo ativo (o maior).
 * Nas laterais aponta para fora da superfície curva; no topo e na base é
 * (0, ±1, 0).
 */
export function tableGradient(x, y, z) {
    const side = x * x + z * z - 0.36 - 2.5 * (y - 0.8) * (y - 0.8);
    const bottom = -y;
    const top = y - 1.6;

    if (side >= bottom && side >= top) {
        return [2 * x, -5 * (y - 0.8), 2 * z];
    }
    return bottom >= top ? [0, -1, 0] : [0, 1, 0];
}

// Domínio [-1.6,1.6] x [-0.2,1.8] x [-1.6,1.6], células de 0.025 x 0.02 x 0.025.
export const TABLE_BOUNDS = { minX: -1.6, maxX: 1.6, minY: -0.2, maxY: 1.8, minZ: -1.6, maxZ: 1.6 };
export const TABLE_RESOLUTION = [128, 100, 128];

export function createTableMesh() {
    return marchingCubes(tableField, tableGradient, TABLE_BOUNDS, TABLE_RESOLUTION);
}
