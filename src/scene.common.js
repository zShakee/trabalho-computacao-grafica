/**
 * Declarações WGSL compartilhadas entre vertex e fragment shader.
 *
 * Alinhamento (uniform buffers): todos os membros são mat4x4f ou vec4f,
 * portanto cada um ocupa múltiplos de 16 bytes e não há padding implícito.
 *
 * SceneUniforms (group 0), 160 bytes, atualizado a cada quadro:
 *   viewProj (64) | cameraPos (16) | lightPos0 | lightColor0 | lightPos1 | lightColor1 | ambient
 *
 * ObjectUniforms (group 1), 160 bytes, escrito uma vez (objetos estáticos):
 *   model (64) | normalMatrix (64) | baseColor (16) | material (16)
 *   material = (ks especular, expoente especular, usa textura 0/1, ka ambiente)
 */
export default /* wgsl */ `
struct SceneUniforms {
  viewProj : mat4x4f,
  cameraPos : vec4f,
  lightPos0 : vec4f,
  lightColor0 : vec4f,
  lightPos1 : vec4f,
  lightColor1 : vec4f,
  ambient : vec4f,
};

struct ObjectUniforms {
  model : mat4x4f,
  normalMatrix : mat4x4f,
  baseColor : vec4f,
  material : vec4f,
};

struct VSOut {
  @builtin(position) position : vec4f,
  @location(0) worldPos : vec3f,
  @location(1) worldNormal : vec3f,
  @location(2) uv : vec2f,
};

@group(0) @binding(0) var<uniform> scene : SceneUniforms;
@group(1) @binding(0) var<uniform> obj : ObjectUniforms;
`;