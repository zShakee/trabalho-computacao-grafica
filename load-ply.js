// Carrega um arquivo PLY (ascii, binary_little_endian ou binary_big_endian)
// e devolve { coords, indices } no mesmo formato de parseMesh():
// coords em xyzw (w = 1) e indices com 3 índices por triângulo.

const TYPES = {
    char: ['getInt8', 1], int8: ['getInt8', 1],
    uchar: ['getUint8', 1], uint8: ['getUint8', 1],
    short: ['getInt16', 2], int16: ['getInt16', 2],
    ushort: ['getUint16', 2], uint16: ['getUint16', 2],
    int: ['getInt32', 4], int32: ['getInt32', 4],
    uint: ['getUint32', 4], uint32: ['getUint32', 4],
    float: ['getFloat32', 4], float32: ['getFloat32', 4],
    double: ['getFloat64', 8], float64: ['getFloat64', 8],
};

function parseHeader(bytes) {
    // O cabeçalho é ASCII e termina em "end_header\n".
    const probe = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 8192)));
    const match = /end_header\r?\n/.exec(probe);
    if (!match || !probe.startsWith('ply')) {
        throw new Error('Arquivo PLY inválido.');
    }
    const headerEnd = match.index + match[0].length;
    const elements = [];
    let format = null;

    for (const line of probe.slice(0, match.index).split(/\r?\n/)) {
        const t = line.trim().split(/\s+/);
        if (t[0] === 'format') {
            format = t[1];
        } else if (t[0] === 'element') {
            elements.push({ name: t[1], count: Number(t[2]), properties: [] });
        } else if (t[0] === 'property') {
            const element = elements[elements.length - 1];
            if (t[1] === 'list') {
                element.properties.push({ name: t[4], list: true, countType: t[2], type: t[3] });
            } else {
                element.properties.push({ name: t[2], list: false, type: t[1] });
            }
        }
    }
    return { format, elements, headerEnd };
}

export function parsePly(buffer) {
    const bytes = new Uint8Array(buffer);
    const { format, elements, headerEnd } = parseHeader(bytes);
    const coords = [];
    const indices = [];

    // Leitor genérico: devolve uma função read(type) que avança no corpo.
    let read;
    if (format === 'ascii') {
        const tokens = new TextDecoder().decode(bytes.subarray(headerEnd)).trim().split(/\s+/);
        let p = 0;
        read = () => Number(tokens[p++]);
    } else {
        const view = new DataView(buffer, headerEnd);
        const little = format === 'binary_little_endian';
        let offset = 0;
        read = (type) => {
            const [method, size] = TYPES[type];
            const value = view[method](offset, little);
            offset += size;
            return value;
        };
    }

    for (const element of elements) {
        for (let i = 0; i < element.count; i++) {
            const row = {};
            let list = null;
            for (const prop of element.properties) {
                if (prop.list) {
                    const n = read(prop.countType);
                    list = [];
                    for (let k = 0; k < n; k++) {
                        list.push(read(prop.type));
                    }
                } else {
                    row[prop.name] = read(prop.type);
                }
            }
            if (element.name === 'vertex') {
                coords.push(row.x, row.y, row.z, 1);
            } else if (element.name === 'face' && list) {
                // Triangula polígonos em leque.
                for (let k = 1; k < list.length - 1; k++) {
                    indices.push(list[0], list[k], list[k + 1]);
                }
            }
        }
    }

    if (coords.length === 0 || indices.length === 0) {
        throw new Error('PLY sem vértices ou faces.');
    }
    return { coords, indices };
}

export async function loadPly(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Could not load PLY: HTTP ${response.status}.`);
    }
    return parsePly(await response.arrayBuffer());
}

/**
 * Garante que a orientação (ordem CCW) das faces aponte para fora do objeto.
 * Para cada face, compara a normal com o vetor centróide-da-malha -> centro-da-face;
 * se a soma ponderada for negativa, inverte todas as faces. Assim as normais
 * por vértice (calculadas a partir da orientação) apontam para fora.
 */
export function orientOutward(coords, indices) {
    const n = coords.length / 4;
    const c = [0, 0, 0];
    for (let i = 0; i < coords.length; i += 4) {
        c[0] += coords[i]; c[1] += coords[i + 1]; c[2] += coords[i + 2];
    }
    c[0] /= n; c[1] /= n; c[2] /= n;

    let score = 0;
    for (let t = 0; t < indices.length; t += 3) {
        const a = indices[t] * 4, b = indices[t + 1] * 4, d = indices[t + 2] * 4;
        const e1 = [coords[b] - coords[a], coords[b + 1] - coords[a + 1], coords[b + 2] - coords[a + 2]];
        const e2 = [coords[d] - coords[a], coords[d + 1] - coords[a + 1], coords[d + 2] - coords[a + 2]];
        const nx = e1[1] * e2[2] - e1[2] * e2[1];
        const ny = e1[2] * e2[0] - e1[0] * e2[2];
        const nz = e1[0] * e2[1] - e1[1] * e2[0];
        const mx = (coords[a] + coords[b] + coords[d]) / 3 - c[0];
        const my = (coords[a + 1] + coords[b + 1] + coords[d + 1]) / 3 - c[1];
        const mz = (coords[a + 2] + coords[b + 2] + coords[d + 2]) / 3 - c[2];
        score += nx * mx + ny * my + nz * mz;
    }

    if (score < 0) {
        for (let t = 0; t < indices.length; t += 3) {
            const tmp = indices[t + 1];
            indices[t + 1] = indices[t + 2];
            indices[t + 2] = tmp;
        }
    }
    return score < 0;
}
