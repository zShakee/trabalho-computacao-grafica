export default /* wgsl */ `
struct Uniforms {
  model : mat4x4f,
  view : mat4x4f,
  projection : mat4x4f,
  normalMatrix : mat4x4f,
  lightPos0 : vec4f,
  lightPos1 : vec4f,
  lightColor0 : vec4f,
  lightColor1 : vec4f,
  materialColor : vec4f, // rgb = cor sólida, a = peso da textura (0 ou 1)
  ka : vec4f,
  kd : vec4f,
  ks : vec4f,
  params : vec4f,        // x = expoente especular
};

struct VertexOutput {
  @builtin(position) position : vec4f,
  @location(0) uv : vec2f,
  @location(1) viewPosition : vec3f,
  @location(2) viewNormal : vec3f,
};

@group(0) @binding(0) var<uniform> uniforms : Uniforms;

@vertex
fn main(
  @location(0) position : vec4f,
  @location(1) normal : vec4f,
  @location(2) uv : vec2f,
) -> VertexOutput {
  // Posição e normal no sistema da câmera (mesmo sistema usado para as luzes).
  let viewPosition = uniforms.view * uniforms.model * position;

  var output : VertexOutput;
  output.position = uniforms.projection * viewPosition;
  output.uv = uv;
  output.viewPosition = viewPosition.xyz;
  output.viewNormal = (uniforms.normalMatrix * normal).xyz;
  return output;
}
`;
