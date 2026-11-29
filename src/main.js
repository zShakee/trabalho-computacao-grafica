import vertShaderSrc from './scene.vert.js';
import fragShaderSrc from './scene.frag.js';
import WebGPU from '../lib/webgpu.js';
import {
    createIdentityMat4,
    createNormalMat4,
    createPerspectiveMat4,
    multiplyMat4,
} from '../lib/utils.js';
import { loadPly } from './ply-loader.js';
import { HalfEdgeDS } from './half-edge.js';
import { marchingCubes } from './marching-cubes.js';
import { OrbitCamera } from './camera.js';
import { computeBounds, createBunnyModelMatrix, createFloor, withZeroUVs } from './geometry.js';
import { createMippedTexture } from './texture.js';

// ---------------------------------------------------------------- parâmetros
const TABLE_TOP_Y = 1.6;          // topo da mesa (F = y - 1.6)
const BUNNY_HEIGHT = 1.2;         // altura do Bunny no mundo
const GRID_BOUNDS = { minX: -1.6, maxX: 1.6, minY: -0.2, maxY: 1.8, minZ: -1.6, maxZ: 1.6 };
const GRID_RESOLUTION = [80, 50, 80]; // dx = dy = dz = 0.04; y = 0 e y = 1.6 caem em planos da grade
const FLOOR_HALF_SIZE = 40;
const FLOOR_TILE_SIZE = 2;        // a textura se repete a cada 2 unidades
const BACKGROUND = { r: 0.2, g: 0.21, b: 0.23, a: 1 };

// ---------------------------------------------------------------- mesa implícita
const tableField = (x, y, z) =>
    Math.max(x * x + z * z - 0.36 - 2.5 * (y - 0.8) ** 2, -y, y - TABLE_TOP_Y);

// Gradiente do termo ativo do max(): aponta para fora (F cresce para fora).
function tableGradient(x, y, z) {
    const g1 = x * x + z * z - 0.36 - 2.5 * (y - 0.8) ** 2;
    const g2 = -y;
    const g3 = y - TABLE_TOP_Y;

    if (g1 >= g2 && g1 >= g3) {
        return [2 * x, -5 * (y - 0.8), 2 * z]; // lateral curva
    }
    return g2 > g3 ? [0, -1, 0] : [0, 1, 0];   // base plana / topo plano
}

// ---------------------------------------------------------------- half-edge -> geometria
// getVBOs() devolve [coords, colors, normals, indices] com stride 4 (xyzw).
// O pipeline desta cena usa posições e normais xyz (stride 3): descarta o w.
function halfEdgeToGeometry([coords, , normals, indices]) {
    const count = coords.length / 4;
    const positions = new Float32Array(count * 3);
    const normalsXYZ = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
        positions[3 * i] = coords[4 * i];
        positions[3 * i + 1] = coords[4 * i + 1];
        positions[3 * i + 2] = coords[4 * i + 2];
        normalsXYZ[3 * i] = normals[4 * i];
        normalsXYZ[3 * i + 1] = normals[4 * i + 1];
        normalsXYZ[3 * i + 2] = normals[4 * i + 2];
    }

    return { positions, normals: normalsXYZ, indices: new Uint32Array(indices) };
}

// ---------------------------------------------------------------- objeto da cena
class SceneObject {
    constructor(gpu, program, geometry, material, model, texture, sampler) {
        this.program = program;
        this.shape = gpu.createShape({
            buffers: [geometry.positions, geometry.normals, geometry.uvs],
            vertexCount: geometry.positions.length / 3,
            indices: geometry.indices,
        });

        // Layout: model(0) normalMatrix(16) baseColor(32) material(36) -> 40 floats
        const data = new Float32Array(40);
        data.set(model, 0);
        data.set(createNormalMat4(model), 16); // transpose(inverse(Model))
        data.set([...material.baseColor, 1], 32);
        data.set([material.specular, material.shininess, material.useTexture ? 1 : 0, material.ambient], 36);

        this.uniformBuffer = gpu.createUniformBuffer(data);
        this.bindGroup = gpu.createBindGroup(program, [
            { binding: 0, resource: { buffer: this.uniformBuffer } },
            { binding: 1, resource: sampler },
            { binding: 2, resource: texture.createView() },
        ], 1);
    }

    draw(gpu, sceneBindGroup) {
        gpu.draw(this.program, this.shape, [sceneBindGroup, this.bindGroup]);
    }
}

// ---------------------------------------------------------------- aplicação
class Main {
    async init() {
        this.gpu = await WebGPU.createCanvas('#glcanvas', 1024, 768, { clearColor: BACKGROUND });
        const gpu = this.gpu;

        const [ply, floorTexture] = await Promise.all([
            loadPly(new URL('../assets/bun_zipper.ply', import.meta.url)),
            createMippedTexture(gpu, new URL('../assets/Tiles074_1K-JPG_Color.jpg', import.meta.url)),
        ]);

        // --- Bunny: half-edge -> normais por vértice (via estrela de cada vértice)
        const halfEdge = new HalfEdgeDS();
        halfEdge.build(ply.coords, ply.indices);
        const bunnyMesh = halfEdgeToGeometry(halfEdge.getVBOs());

        const boundaryHalfEdges = halfEdge.halfEdges.filter((he) => he.opposite === null).length;
        const bunnyStats = {
            vertices: halfEdge.vertices.length,
            faces: halfEdge.faces.length,
            halfEdges: halfEdge.halfEdges.length,
            boundaryHalfEdges,
        };

        // --- Bunny: apoia a base em y = 1.6, centralizado em X/Z
        const bounds = computeBounds(bunnyMesh.positions);
        const placement = createBunnyModelMatrix(bounds, TABLE_TOP_Y, BUNNY_HEIGHT);
        console.assert(Math.abs(placement.worldMin[1] - TABLE_TOP_Y) < 1e-6,
            'A base do Bunny deve estar em y = 1.6');

        // --- Mesa: Marching Cubes (uma vez, na inicialização)
        const tableMesh = marchingCubes(tableField, tableGradient, GRID_BOUNDS, GRID_RESOLUTION);
        const tableBounds = computeBounds(tableMesh.positions);

        // --- Pipeline único: buffers de posição, normal e UV
        this.program = gpu.createProgram(vertShaderSrc, fragShaderSrc, {
            cullMode: 'none',
            buffers: [
                { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
                { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] },
                { arrayStride: 8, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x2' }] },
            ],
        });

        const repeatSampler = gpu.createSampler({
            addressModeU: 'repeat',
            addressModeV: 'repeat',
            magFilter: 'linear',
            minFilter: 'linear',
            mipmapFilter: 'linear',
            maxAnisotropy: 16,
        });
        const whiteTexture = gpu.createTextureFromData(new Uint8Array([255, 255, 255, 255]), {
            size: [1, 1],
            format: 'rgba8unorm',
        });

        const identity = createIdentityMat4();

        this.objects = [
            new SceneObject(gpu, this.program, createFloor(FLOOR_HALF_SIZE, FLOOR_TILE_SIZE),
                { baseColor: [1, 1, 1], specular: 0.04, shininess: 12, useTexture: true, ambient: 0.35 },
                identity, floorTexture, repeatSampler),
            new SceneObject(gpu, this.program, withZeroUVs(tableMesh),
                { baseColor: [0.22, 0.42, 0.88], specular: 0.2, shininess: 32, useTexture: false, ambient: 0.35 },
                identity, whiteTexture, repeatSampler),
            new SceneObject(gpu, this.program, withZeroUVs(bunnyMesh),
                { baseColor: [0.96, 0.91, 0.78], specular: 0.15, shininess: 24, useTexture: false, ambient: 0.35 },
                placement.model, whiteTexture, repeatSampler),
        ];

        // --- Uniform da cena (câmera + 2 luzes pontuais FIXAS no mundo)
        this.sceneData = new Float32Array(40);
        this.sceneData.set([-5, 8, 6, 1], 20);         // lightPos0
        this.sceneData.set([0.85, 0.82, 0.78, 1], 24); // lightColor0 (quente)
        this.sceneData.set([6, 5, -4, 1], 28);         // lightPos1
        this.sceneData.set([0.4, 0.45, 0.55, 1], 32);  // lightColor1 (fria, mais fraca)
        this.sceneData.set([1, 1, 1, 1], 36);          // ambient

        this.sceneBuffer = gpu.createUniformBuffer(this.sceneData);
        this.sceneBindGroup = gpu.createBindGroup(this.program,
            [{ binding: 0, resource: { buffer: this.sceneBuffer } }], 0);

        // --- Câmera orbital apontada para o centro da mesa + Bunny
        this.camera = new OrbitCamera(gpu.canvas, {
            target: [0, 1.5, 0],
            distance: 7,
            azimuth: 0.6,
            elevation: 0.42,
            minDistance: 3,
            maxDistance: 20,
        });

        const f = (v) => v.toFixed(3);
        document.querySelector('#info').textContent =
            `Bunny (half-edge): ${bunnyStats.vertices} vértices, ${bunnyStats.faces} faces, `
            + `${bunnyStats.halfEdges} semi-arestas, ${bunnyStats.boundaryHalfEdges} semi-arestas de bordo\n`
            + `Bunny no mundo: escala ${f(placement.scale)}, y ∈ [${f(placement.worldMin[1])}, ${f(placement.worldMax[1])}], `
            + `x ∈ [${f(placement.worldMin[0])}, ${f(placement.worldMax[0])}], z ∈ [${f(placement.worldMin[2])}, ${f(placement.worldMax[2])}]\n`
            + `Mesa (Marching Cubes ${GRID_RESOLUTION.join('x')}): ${tableMesh.positions.length / 3} vértices, `
            + `${tableMesh.indices.length / 3} triângulos, y ∈ [${f(tableBounds.min[1])}, ${f(tableBounds.max[1])}]\n`
            + 'Mouse: arrastar = órbita | roda = distância';

        console.info('Half-edge:', bunnyStats);
    }

    updateSceneUniform() {
        const canvas = this.gpu.canvas;
        const aspect = canvas.width / canvas.height;

        const view = this.camera.getViewMatrix();
        const projection = createPerspectiveMat4(Math.PI / 4, aspect, 0.1, 200);
        const viewProjection = multiplyMat4(projection, view);

        this.sceneData.set(viewProjection, 0);
        this.sceneData.set([...this.camera.eye, 1], 16);
        this.gpu.writeBuffer(this.sceneBuffer, this.sceneData);
    }

    draw() {
        this.gpu.start();
        this.updateSceneUniform();
        for (const object of this.objects) {
            object.draw(this.gpu, this.sceneBindGroup);
        }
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
    document.body.insertAdjacentHTML('beforeend', `<p style="color:#f66">${error.message}</p>`);
}