import vertShaderSrc from './scene.vert.js';
import fragShaderSrc from './scene.frag.js';
import WebGPU from '../lib/webgpu.js';
import { HalfEdgeDS } from '../lib/half-edge.js';
import { loadPly, orientOutward } from './load-ply.js';
import { loadMesh } from './load-mesh.js';
import { createTableMesh, TABLE_RESOLUTION } from './marching-cubes.js';
import {
    createLookAtMat4,
    createNormalMat4,
    createPerspectiveMat4,
    createScaleMat4,
    createTranslationMat4,
    multiplyMat4,
} from '../lib/utils.js';

const CANVAS_WIDTH = 1024;
const CANVAS_HEIGHT = 768;

// Arquivo de textura do pacote 1K-JPG do ambientCG (Tiles074): apenas o "Color".
const FLOOR_TEXTURE_URL = './Tiles074_1K-JPG_Color.jpg';

const TABLE_HEIGHT = 1.6;
const BUNNY_HEIGHT = 1.1; // altura final do Bunny na cena

/* ------------------------------------------------------------------ */
/* Texturas                                                            */
/* ------------------------------------------------------------------ */

/**
 * Cria uma textura 2D com cadeia completa de mipmaps (cada nível é reamostrado
 * pelo navegador com qualidade alta). Evita cintilação do padrão do chão ao
 * longe, onde muitos texels caem no mesmo pixel.
 */
async function createMippedTexture(gpu, bitmap) {
    const levels = Math.floor(Math.log2(Math.max(bitmap.width, bitmap.height))) + 1;
    const texture = gpu.device.createTexture({
        size: [bitmap.width, bitmap.height, 1],
        format: 'rgba8unorm',
        mipLevelCount: levels,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });

    for (let level = 0; level < levels; level++) {
        const width = Math.max(1, bitmap.width >> level);
        const height = Math.max(1, bitmap.height >> level);
        const source = level === 0
            ? bitmap
            : await createImageBitmap(bitmap, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
        gpu.device.queue.copyExternalImageToTexture(
            { source },
            { texture, mipLevel: level },
            [width, height],
        );
    }
    return texture;
}

/** Textura de ladrilhos gerada por código, usada só se o arquivo Tiles074 não existir. */
async function createFallbackTileBitmap() {
    const size = 512;
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#8a8478'; // rejunte
    ctx.fillRect(0, 0, size, size);
    const tile = size / 2;
    const shades = [['#d9d2c3', '#cfc7b6'], ['#c9c1b0', '#d6cebd']];
    for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 2; c++) {
            ctx.fillStyle = shades[r][c];
            ctx.fillRect(c * tile + 6, r * tile + 6, tile - 12, tile - 12);
        }
    }
    return createImageBitmap(canvas);
}

async function loadFloorTexture(gpu) {
    let bitmap;
    try {
        const response = await fetch(new URL(FLOOR_TEXTURE_URL, import.meta.url));
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        bitmap = await createImageBitmap(await response.blob());
    } catch (error) {
        console.warn(`Textura ${FLOOR_TEXTURE_URL} não encontrada (${error.message}); usando textura procedural.`);
        bitmap = await createFallbackTileBitmap();
    }
    return createMippedTexture(gpu, bitmap);
}

/* ------------------------------------------------------------------ */
/* Geometrias                                                          */
/* ------------------------------------------------------------------ */

/** Chão: quadrado no plano y = 0 formado por 2 triângulos, com UVs repetidos. */
function createFloorGeometry(halfSize = 24, repeats = 24) {
    const y = -0.002; // 2 mm abaixo da base da mesa para evitar z-fighting
    const s = halfSize;
    return {
        positions: new Float32Array([
            -s, y, s, 1,   s, y, s, 1,   s, y, -s, 1,   -s, y, -s, 1,
        ]),
        normals: new Float32Array([
            0, 1, 0, 0,   0, 1, 0, 0,   0, 1, 0, 0,   0, 1, 0, 0,
        ]),
        uvs: new Float32Array([
            0, repeats,   repeats, repeats,   repeats, 0,   0, 0,
        ]),
        indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    };
}

/** Constrói a half-edge do Bunny e extrai posições/normais por vértice. */
function createBunnyGeometry(coords, indices) {
    if (orientOutward(coords, indices)) {
        console.info('Orientação das faces do Bunny invertida para apontar para fora.');
    }
    const heds = new HalfEdgeDS();
    heds.build(coords, indices); // vértices, semi-arestas, faces e normais pela estrela

    const [positions, , normals, triangles] = heds.getVBOs();
    const boundary = heds.halfEdges.filter((he) => he.opposite === null).length;
    console.info(`Bunny: ${heds.vertices.length} vértices, ${heds.faces.length} faces, `
        + `${boundary} semi-arestas de bordo.`);

    return {
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
        uvs: new Float32Array((positions.length / 4) * 2), // sem textura
        indices: new Uint32Array(triangles),
        bounds: computeBounds(positions),
    };
}

function computeBounds(positions) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 4) {
        for (let c = 0; c < 3; c++) {
            min[c] = Math.min(min[c], positions[i + c]);
            max[c] = Math.max(max[c], positions[i + c]);
        }
    }
    return { min, max };
}

async function loadBunnyData() {
    try {
        return await loadPly(new URL('./bun_zipper.ply', import.meta.url));
    } catch (error) {
        console.warn(`bun_zipper.ply indisponível (${error.message}); usando bunny.mesh (mesma malha).`);
        return loadMesh(new URL('./bunny.mesh', import.meta.url));
    }
}

/* ------------------------------------------------------------------ */
/* Objetos da cena                                                     */
/* ------------------------------------------------------------------ */

class SceneObject {
    constructor(gpu, program, geometry, model, material, texture, sampler) {
        this.program = program;
        this.model = model;
        this.material = material;

        this.shape = gpu.createShape({
            buffers: [geometry.positions, geometry.normals, geometry.uvs],
            indices: geometry.indices,
            indexFormat: 'uint32',
            vertexCount: geometry.positions.length / 4,
        });

        this.uniform = {
            data: new Float32Array(100),
            buffer: gpu.createUniformBuffer(new Float32Array(100)),
        };
        this.bindGroup = gpu.createBindGroup(program, [
            { binding: 0, resource: { buffer: this.uniform.buffer } },
            { binding: 1, resource: sampler },
            { binding: 2, resource: texture.createView() },
        ]);
    }

    updateUniform(view, projection, lights) {
        const d = this.uniform.data;
        const normalMatrix = createNormalMat4(multiplyMat4(view, this.model));

        d.set(this.model, 0);
        d.set(view, 16);
        d.set(projection, 32);
        d.set(normalMatrix, 48);
        d.set(lights[0].position, 64);
        d.set(lights[1].position, 68);
        d.set(lights[0].color, 72);
        d.set(lights[1].color, 76);
        d.set(this.material.color, 80); // rgb + peso da textura
        d.set(this.material.ka, 84);
        d.set(this.material.kd, 88);
        d.set(this.material.ks, 92);
        d.set([this.material.shininess, 0, 0, 0], 96);
    }

    draw(gpu, view, projection, lights) {
        this.updateUniform(view, projection, lights);
        gpu.writeBuffer(this.uniform.buffer, this.uniform.data);
        gpu.draw(this.program, this.shape, [this.bindGroup]);
    }
}

class Scene {
    constructor(gpu, bunnyData, floorTexture) {
        // Luzes fixas no mundo (não dependem da câmera).
        this.lights = [
            { position: [-4, 7, 5, 1], color: [1.0, 0.96, 0.9, 0] },
            { position: [6, 5, 3, 1], color: [0.55, 0.62, 0.8, 0] },
        ];

        // Câmera: sempre olhando para o centro da mesa + Bunny; a roda muda só a distância.
        this.target = [0, 1.35, 0];
        this.azimuth = 0.55;
        this.elevation = 0.42;
        this.distance = 7.5;

        this.program = gpu.createProgram(vertShaderSrc, fragShaderSrc, {
            cullMode: 'none',
            buffers: [
                { arrayStride: 4 * 4, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] },
                { arrayStride: 4 * 4, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x4' }] },
                { arrayStride: 2 * 4, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x2' }] },
            ],
        });

        const whiteTexture = gpu.createTextureFromData(new Uint8Array([255, 255, 255, 255]), { size: [1, 1] });
        const solidSampler = gpu.createSampler({ magFilter: 'nearest', minFilter: 'nearest' });
        const floorSampler = gpu.createSampler({
            addressModeU: 'repeat',
            addressModeV: 'repeat',
            magFilter: 'linear',
            minFilter: 'linear',
            mipmapFilter: 'linear',
            maxAnisotropy: 8,
        });

        // --- Bunny: escala + translação para ficar centralizado e apoiado no topo da mesa.
        const bunny = createBunnyGeometry(bunnyData.coords, bunnyData.indices);
        const { min, max } = bunny.bounds;
        const s = BUNNY_HEIGHT / (max[1] - min[1]);
        let bunnyModel = createTranslationMat4(-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2);
        bunnyModel = multiplyMat4(createScaleMat4(s, s, s), bunnyModel);
        bunnyModel = multiplyMat4(createTranslationMat4(0, TABLE_HEIGHT, 0), bunnyModel);

        // --- Mesa: malha gerada pelo marching cubes (já em coordenadas do mundo).
        const t0 = performance.now();
        const tableMesh = createTableMesh();
        console.info(`Mesa: grade ${TABLE_RESOLUTION.join('x')}, ${tableMesh.positions.length / 4} vértices, `
            + `${tableMesh.indices.length / 3} triângulos (${(performance.now() - t0).toFixed(0)} ms).`);
        const table = {
            positions: tableMesh.positions,
            normals: tableMesh.normals,
            uvs: new Float32Array((tableMesh.positions.length / 4) * 2),
            indices: tableMesh.indices,
        };

        const identity = createTranslationMat4(0, 0, 0);

        this.objects = [
            new SceneObject(gpu, this.program, createFloorGeometry(), identity, {
                color: [1, 1, 1, 1], // a = 1: usa a cor amostrada da textura
                ka: [0.3, 0.3, 0.3, 0], kd: [0.85, 0.85, 0.85, 0], ks: [0.12, 0.12, 0.12, 0], shininess: 16,
            }, floorTexture, floorSampler),
            new SceneObject(gpu, this.program, table, identity, {
                color: [0.12, 0.3, 0.85, 0],
                ka: [0.25, 0.25, 0.25, 0], kd: [0.8, 0.8, 0.8, 0], ks: [0.25, 0.25, 0.25, 0], shininess: 32,
            }, whiteTexture, solidSampler),
            new SceneObject(gpu, this.program, bunny, bunnyModel, {
                color: [0.93, 0.9, 0.82, 0],
                ka: [0.25, 0.25, 0.25, 0], kd: [0.8, 0.8, 0.8, 0], ks: [0.2, 0.2, 0.2, 0], shininess: 32,
            }, whiteTexture, solidSampler),
        ];
    }

    createViewMatrix() {
        const cosE = Math.cos(this.elevation);
        const eye = [
            this.target[0] + this.distance * cosE * Math.sin(this.azimuth),
            this.target[1] + this.distance * Math.sin(this.elevation),
            this.target[2] + this.distance * cosE * Math.cos(this.azimuth),
        ];
        return createLookAtMat4(eye, this.target, [0, 1, 0], true);
    }

    createProjectionMatrix() {
        return createPerspectiveMat4(Math.PI / 4, CANVAS_WIDTH / CANVAS_HEIGHT, 0.1, 100);
    }

    draw(gpu) {
        const view = this.createViewMatrix();
        const projection = this.createProjectionMatrix();
        for (const object of this.objects) {
            object.draw(gpu, view, projection, this.lights);
        }
    }
}

class Main {
    async init() {
        // Fundo: cor sólida; teste de profundidade ligado por padrão no wrapper.
        this.gpu = await WebGPU.createCanvas('#glcanvas', CANVAS_WIDTH, CANVAS_HEIGHT, {
            clearColor: { r: 0.68, g: 0.78, b: 0.88, a: 1 },
        });

        const [bunnyData, floorTexture] = await Promise.all([
            loadBunnyData(),
            loadFloorTexture(this.gpu),
        ]);
        this.scene = new Scene(this.gpu, bunnyData, floorTexture);

        // A roda do mouse controla a distância da câmera ao centro da cena.
        this.gpu.canvas.addEventListener('wheel', (event) => {
            event.preventDefault();
            const factor = Math.exp(event.deltaY * 0.001);
            this.scene.distance = Math.min(20, Math.max(3, this.scene.distance * factor));
        }, { passive: false });
    }

    draw() {
        this.gpu.start();
        this.scene.draw(this.gpu);
        this.gpu.finish();
        requestAnimationFrame(this.draw.bind(this));
    }
}

try {
    const app = new Main();
    await app.init();
    app.draw();
} catch (error) {
    console.error(error);
    document.body.insertAdjacentHTML('beforeend', `<p>${error.message}</p>`);
}
