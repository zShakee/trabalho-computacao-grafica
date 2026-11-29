/**
 * Parser de arquivos PLY em formato ASCII (como bun_zipper.ply).
 * Lê o cabeçalho para descobrir a ordem dos elementos e das propriedades,
 * extrai x, y, z de cada vértice e triangula as faces (leque) caso
 * existam polígonos com mais de três vértices.
 *
 * Retorna o mesmo formato de load-mesh.js:
 *   coords:  Float32Array com 4 floats (x, y, z, 1) por vértice
 *   indices: Uint32Array com 3 índices por triângulo
 */
export function parsePly(text) {
    const lines = text.split(/\r?\n/);

    if (lines[0].trim() !== 'ply') {
        throw new Error('Arquivo inválido: o cabeçalho PLY não foi encontrado.');
    }

    let format = null;
    const elements = [];
    let current = null;
    let cursor = 1;

    for (; cursor < lines.length; cursor++) {
        const line = lines[cursor].trim();
        if (line === 'end_header') {
            cursor++;
            break;
        }

        const tokens = line.split(/\s+/);
        if (tokens[0] === 'format') {
            format = tokens[1];
        } else if (tokens[0] === 'element') {
            current = { name: tokens[1], count: parseInt(tokens[2], 10), properties: [] };
            elements.push(current);
        } else if (tokens[0] === 'property' && current) {
            if (tokens[1] === 'list') {
                current.properties.push({ list: true, name: tokens[4] });
            } else {
                current.properties.push({ list: false, name: tokens[2] });
            }
        }
    }

    if (format !== 'ascii') {
        throw new Error(`Formato PLY "${format}" não suportado: use a versão ASCII de bun_zipper.ply.`);
    }

    const vertexElement = elements.find((e) => e.name === 'vertex');
    const faceElement = elements.find((e) => e.name === 'face');
    if (!vertexElement || !faceElement) {
        throw new Error('O PLY precisa conter os elementos "vertex" e "face".');
    }

    const xi = vertexElement.properties.findIndex((p) => p.name === 'x');
    const yi = vertexElement.properties.findIndex((p) => p.name === 'y');
    const zi = vertexElement.properties.findIndex((p) => p.name === 'z');
    if (xi < 0 || yi < 0 || zi < 0) {
        throw new Error('O elemento "vertex" precisa das propriedades x, y e z.');
    }

    const coords = new Float32Array(vertexElement.count * 4);
    const indices = [];

    // Os elementos aparecem no corpo do arquivo na mesma ordem do cabeçalho.
    for (const element of elements) {
        for (let n = 0; n < element.count; n++) {
            const tokens = lines[cursor++].trim().split(/\s+/);

            if (element === vertexElement) {
                coords[4 * n] = parseFloat(tokens[xi]);
                coords[4 * n + 1] = parseFloat(tokens[yi]);
                coords[4 * n + 2] = parseFloat(tokens[zi]);
                coords[4 * n + 3] = 1;
            } else if (element === faceElement) {
                const count = parseInt(tokens[0], 10);
                const face = [];
                for (let k = 1; k <= count; k++) {
                    const index = parseInt(tokens[k], 10);
                    if (!(index >= 0 && index < vertexElement.count)) {
                        throw new Error(`Índice de vértice inválido na face ${n}.`);
                    }
                    face.push(index);
                }
                // Triangulação em leque para polígonos convexos (triângulos passam direto).
                for (let k = 1; k + 1 < count; k++) {
                    indices.push(face[0], face[k], face[k + 1]);
                }
            }
        }
    }

    return { coords, indices: new Uint32Array(indices) };
}

export async function loadPly(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Não foi possível carregar ${url}: HTTP ${response.status}.`);
    }
    return parsePly(await response.text());
}