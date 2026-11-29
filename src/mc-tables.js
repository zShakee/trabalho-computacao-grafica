/**
 * Tabelas do Marching Cubes (256 casos), construídas deterministicamente.
 *
 * Numeração dos cantos: o canto i tem coordenadas (i & 1, (i >> 1) & 1, (i >> 2) & 1).
 * Um canto está DENTRO quando F < 0 (bit i da máscara = 1).
 *
 * Arestas (par de cantos, sempre com o menor índice primeiro):
 *   0:(0,1) 1:(2,3) 2:(4,5) 3:(6,7)      -> paralelas a x
 *   4:(0,2) 5:(1,3) 6:(4,6) 7:(5,7)      -> paralelas a y
 *   8:(0,4) 9:(1,5) 10:(2,6) 11:(3,7)    -> paralelas a z
 *
 * Construção de cada caso:
 *  1. edgeTable[mask]: bit e = 1 se os dois cantos da aresta e têm sinais diferentes.
 *  2. Em cada uma das 6 faces do cubo (percorrida no sentido anti-horário visto de FORA),
 *     cada cruzamento "fora -> dentro" é ligado ao cruzamento "dentro -> fora" que
 *     contorna o mesmo canto interno. Em faces ambíguas (4 cruzamentos) os cantos
 *     internos são mantidos separados; a regra depende apenas dos sinais dos 4 cantos
 *     da face, logo cubos vizinhos escolhem o mesmo segmento na face compartilhada
 *     e a malha final é fechada (sem buracos).
 *  3. Os segmentos orientados formam ciclos de arestas; cada ciclo é um polígono
 *     (normal apontando para fora do sólido, F crescente), triangulado em leque.
 */
export const EDGE_CORNERS = [
    [0, 1], [2, 3], [4, 5], [6, 7],
    [0, 2], [1, 3], [4, 6], [5, 7],
    [0, 4], [1, 5], [2, 6], [3, 7],
];

function buildEdgeLookup() {
    const lookup = new Map();
    EDGE_CORNERS.forEach(([a, b], e) => {
        lookup.set(a * 8 + b, e);
        lookup.set(b * 8 + a, e);
    });
    return lookup;
}

// Cada face lista seus 4 cantos em ordem anti-horária vista de fora do cubo.
function buildFaces() {
    const faces = [];
    for (let a = 0; a < 3; a++) {
        const u = (a + 1) % 3;
        const w = (a + 2) % 3; // (u, w, a) é uma base destra: u x w = a
        for (let s = 0; s < 2; s++) {
            const order = [[0, 0], [1, 0], [1, 1], [0, 1]]
                .map(([uu, ww]) => (s << a) | (uu << u) | (ww << w));
            if (s === 0) {
                order.reverse(); // normal externa é -a: inverte o sentido
            }
            faces.push(order);
        }
    }
    return faces;
}

export function buildMarchingCubesTables() {
    const edgeLookup = buildEdgeLookup();
    const faces = buildFaces();

    const edgeTable = new Uint16Array(256);
    const triTable = new Array(256);

    for (let mask = 0; mask < 256; mask++) {
        const inside = (corner) => ((mask >> corner) & 1) === 1;

        // 1) edgeTable
        let edgeBits = 0;
        EDGE_CORNERS.forEach(([a, b], e) => {
            if (inside(a) !== inside(b)) {
                edgeBits |= 1 << e;
            }
        });
        edgeTable[mask] = edgeBits;

        // 2) segmentos orientados por face: next[e] = aresta seguinte no polígono
        const next = new Map();
        for (const face of faces) {
            const starts = []; // transições fora -> dentro
            const ends = [];   // transições dentro -> fora

            for (let k = 0; k < 4; k++) {
                const c = face[k];
                const d = face[(k + 1) % 4];
                if (inside(c) === inside(d)) {
                    continue;
                }
                const e = edgeLookup.get(c * 8 + d);
                if (!inside(c) && inside(d)) {
                    starts.push({ e, k });
                } else {
                    ends.push({ e, k });
                }
            }

            if (starts.length === 1) {
                next.set(starts[0].e, ends[0].e);
            } else if (starts.length === 2) {
                // Face ambígua: contorna cada canto interno separadamente.
                for (const s of starts) {
                    const innerCorner = (s.k + 1) % 4;
                    const end = ends.find((x) => x.k === innerCorner);
                    next.set(s.e, end.e);
                }
            }
        }

        // 3) ciclos -> polígonos -> triângulos em leque
        const triangles = [];
        const visited = new Set();
        for (const startEdge of [...next.keys()].sort((p, q) => p - q)) {
            if (visited.has(startEdge)) {
                continue;
            }
            const loop = [startEdge];
            visited.add(startEdge);
            let current = next.get(startEdge);
            while (current !== startEdge) {
                if (current === undefined || visited.has(current)) {
                    throw new Error(`Tabela do Marching Cubes inconsistente no caso ${mask}.`);
                }
                loop.push(current);
                visited.add(current);
                current = next.get(current);
            }
            for (let i = 1; i + 1 < loop.length; i++) {
                triangles.push(loop[0], loop[i], loop[i + 1]);
            }
        }
        triTable[mask] = Int8Array.from(triangles);
    }

    return { edgeTable, triTable };
}