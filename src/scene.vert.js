import common from './scene.common.js';

/**
 * Vertex shader: leva posição e normal para o espaço do MUNDO.
 *   worldPos    = Model * position
 *   worldNormal = NormalMatrix * normal,  NormalMatrix = transpose(inverse(Model))
 *   clip        = ViewProjection * worldPos
 * A iluminação é calculada no mundo, onde as luzes são fixas.
 */
export default /* wgsl */ `
${common}

@vertex
fn main(
  @location(0) position : vec3f,
  @location(1) normal : vec3f,
  @location(2) uv : vec2f,
) -> VSOut {
  let worldPosition = obj.model * vec4f(position, 1.0);

  var vout : VSOut;
  vout.position = scene.viewProj * worldPosition;
  vout.worldPos = worldPosition.xyz;
  vout.worldNormal = (obj.normalMatrix * vec4f(normal, 0.0)).xyz;
  vout.uv = uv;
  return vout;
}
`;