# Stanford Bunny sobre mesa implícita (WebGPU)

## Como executar
Sirva a pasta `trabalho/` por HTTP (ex.: `python3 -m http.server`) e abra `projeto/main.html` num navegador com WebGPU.

Arquivos a colocar em `projeto/`:
- `Tiles074_1K-JPG_Color.jpg` (somente a imagem *Color* do pacote 1K-JPG do ambientCG). Se não existir, o programa usa uma textura de ladrilhos procedural e avisa no console.
- `bun_zipper.ply` (opcional). Se não existir, usa `bunny.mesh`, que tem a mesma malha (35.947 vértices e 69.451 faces).

## Estrutura
| Arquivo | Conteúdo |
|---|---|
| `lib/half-edge.js` | Half-edge: vértices, semi-arestas, faces, `opposite`, `estrela(v)` e normais por vértice |
| `lib/webgpu.js`, `lib/utils.js` | Código da sala, sem alterações |
| `projeto/load-ply.js` | Leitor PLY (ascii / binário) e verificação da orientação das faces |
| `projeto/marching-cubes.js` | Superfície implícita da mesa |
| `projeto/scene.vert.js`, `scene.frag.js` | Phong por fragmento, 2 luzes, textura opcional |
| `projeto/main.js` | Cena, materiais, câmera e roda do mouse |

## Bunny e half-edge
- `computeOpposites` liga semi-arestas opostas; as que ficam com `opposite === null` são arestas de bordo (a base do Bunny tem 223).
- `computeVertexHe` guarda em cada vértice uma semi-aresta que sai dele, preferindo a de bordo.
- `estrela(v)` percorre as faces incidentes com `he = he.next.next.opposite`. Em vértice interno o laço fecha em `v.he`. Em vértice de bordo a travessia começa numa ponta do leque e termina quando `opposite` é `null`, cobrindo todas as faces.
- `computeNormals` soma, para cada vértice, as normais das faces da estrela (ponderadas pela área) e normaliza. O `getVBOs` entrega essas normais à GPU.
- Conferido: para todos os 35.947 vértices, o tamanho da estrela é igual ao número de faces incidentes.

## Mesa (superfície implícita)
- Grade regular sobre [-1,6; 1,6] x [-0,2; 1,8] x [-1,6; 1,6] com **128 x 100 x 128 células** (passos de 0,025 x 0,02 x 0,025). F é avaliada uma vez por vértice da grade, inclusive com `F < 0` como interior.
- Cada célula é classificada pelos sinais dos 8 vértices; as interseções com as arestas usam interpolação linear. A triangulação de cada célula é feita decompondo o cubo em 6 tetraedros (diagonal 0-6), com 16 casos por tetraedro e sem ambiguidades (variante *marching tetrahedra* do marching cubes). A malha sai fechada (0 arestas de bordo) e tem cerca de 183 mil vértices e 365 mil triângulos, gerada uma única vez na inicialização.
- Normais: gradiente analítico de F no vértice, usando o termo ativo do `max` (laterais curvas, topo e base planos). Os triângulos são orientados para fora segundo o gradiente.
- Limitação: nas quinas vivas (topo/base com a lateral) a malha fica chanfrada em cerca de uma célula.

## Cena e iluminação
- Mesa: y de 0 a 1,6. Bunny: escalado para 1,1 de altura, centralizado em x e z e com o ponto mais baixo em y = 1,6 (escala + translação). Chão: 2 triângulos em y = -0,002 (evita z-fighting com a base da mesa), 24 x 24 repetições da textura com sampler `repeat` e mipmaps.
- Phong por fragmento, duas luzes pontuais fixas no mundo (-4,7,5) e (6,5,3), transformadas pela matriz de visão; posição e normal ficam no sistema da câmera; a normal interpolada é renormalizada no fragmento. Ambiente + difusa + especular, com coeficientes e expoente por material. Bunny e mesa: cor sólida e especular discreto; chão: cor difusa vinda da textura.
- Câmera em perspectiva sempre voltada para (0; 1,35; 0); a roda do mouse altera só a distância (3 a 20). Teste de profundidade `depth24plus`.
