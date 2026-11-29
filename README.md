# Stanford Bunny sobre mesa implícita — WebGPU

## Estrutura de pastas

```
projeto-coelho/
├── index.html
├── README.md
├── RELATORIO.md
├── lib/                       <- copiar SEM alterações de mlage/curso-cg
│   ├── webgpu.js
│   └── utils.js
├── assets/
│   ├── bun_zipper.ply         <- bunny/reconstruction/bun_zipper.ply (Stanford, bun.tar.gz)
│   └── Tiles074_1K-JPG_Color.jpg   <- pacote 1K-JPG do ambientCG (Tiles074)
└── src/
    ├── main.js                <- cena, pipeline, laço de render
    ├── ply-loader.js          <- parser PLY (ASCII)
    ├── half-edge.js           <- estrutura half-edge + normais por vértice
    ├── mc-tables.js           <- edgeTable / triTable (256 casos)
    ├── marching-cubes.js      <- Marching Cubes sobre a grade regular
    ├── geometry.js            <- chão, AABB, matriz de modelo do Bunny
    ├── texture.js             <- textura com mipmaps (sRGB)
    ├── camera.js              <- câmera orbital (mouse + roda)
    ├── scene.common.js        <- structs WGSL compartilhadas
    ├── scene.vert.js          <- vertex shader (espaço do mundo)
    └── scene.frag.js          <- fragment shader (Phong por fragmento)
```

## Execução

1. Copie `webgpu.js` e `utils.js` do repositório `curso-cg` para `lib/`.
2. Coloque `bun_zipper.ply` (ASCII, do pacote `bun.tar.gz` de https://graphics.stanford.edu/data/3Dscanrep/) e `Tiles074_1K-JPG_Color.jpg` em `assets/`.
3. Sirva a pasta por HTTP (módulos ES e `fetch` não funcionam em `file://`):
   ```
   cd projeto-coelho
   python3 -m http.server 8000
   ```
4. Abra `http://localhost:8000/` no Chrome/Edge 113+ (WebGPU habilitado).

## Controles

- Arrastar com o mouse: órbita (azimute/elevação) em torno do centro da mesa e do Bunny.
- Roda do mouse: distância da câmera ao centro da cena.