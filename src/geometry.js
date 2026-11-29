import {
    createScaleMat4,
    createTranslationMat4,
    multiplyMat4,
} from '../lib/utils.js';

/**
 * Caixa envolvente alinhada aos eixos (AABB) de posições empacotadas em xyz.
 */
export function computeBounds(positions) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];

    for (let i = 0; i < positions.length; i += 3) {
        for (let c = 0; c < 3; c++) {
            min[c] = Math.min(min[c], positions[i + c]);
            max[c] = Math.max(max[c], positions[i + c]);
        }
    }
    return { min, max };
}

/**
 * Matriz de modelo do Bunny:
 *   M = T(0, topoDaMesa, 0) * S(s) * T(-cx, -minY, -cz)
 *
 *  1. T(-cx, -minY, -cz): leva o centro da AABB em X/Z para a origem e a base (minY) para y = 0;
 *  2. S(s): escala uniforme para que a altura do Bunny seja targetHeight;
 *  3. T(0, topoDaMesa, 0): apoia a base em y = topoDaMesa.
 * Retorna também a AABB resultante no mundo (para validação).
 */
export function createBunnyModelMatrix(bounds, tableTopY, targetHeight) {
    const { min, max } = bounds;
    const cx = (min[0] + max[0]) / 2;
    const cz = (min[2] + max[2]) / 2;
    const scale = targetHeight / (max[1] - min[1]);

    const center = createTranslationMat4(-cx, -min[1], -cz);
    const scaling = createScaleMat4(scale, scale, scale);
    const lift = createTranslationMat4(0, tableTopY, 0);

    const model = multiplyMat4(lift, multiplyMat4(scaling, center));

    const worldMin = [
        (min[0] - cx) * scale,
        tableTopY,
        (min[2] - cz) * scale,
    ];
    const worldMax = [
        (max[0] - cx) * scale,
        tableTopY + (max[1] - min[1]) * scale,
        (max[2] - cz) * scale,
    ];

    return { model, scale, worldMin, worldMax };
}

/**
 * Chão: um quadrado em y = 0 formado por dois triângulos.
 * As coordenadas de textura crescem além de [0, 1] (uv = xz / tileSize);
 * com addressMode 'repeat' o padrão se repete a cada tileSize unidades.
 */
export function createFloor(halfSize, tileSize, y = 0) {
    const h = halfSize;
    const positions = new Float32Array([
        -h, y, -h,
         h, y, -h,
         h, y,  h,
        -h, y,  h,
    ]);
    const normals = new Float32Array([
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
    ]);
    const uvs = new Float32Array([
        -h / tileSize, -h / tileSize,
         h / tileSize, -h / tileSize,
         h / tileSize,  h / tileSize,
        -h / tileSize,  h / tileSize,
    ]);
    // Triângulos anti-horários vistos de cima (+y).
    const indices = new Uint32Array([0, 3, 2, 0, 2, 1]);

    return { positions, normals, uvs, indices };
}

/**
 * Objetos sem textura recebem UVs nulas (o buffer de UV existe para todos os objetos).
 */
export function withZeroUVs(geometry) {
    return { ...geometry, uvs: new Float32Array((geometry.positions.length / 3) * 2) };
}