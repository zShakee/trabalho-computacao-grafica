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
  materialColor : vec4f,
  ka : vec4f,
  kd : vec4f,
  ks : vec4f,
  params : vec4f,
};

@group(0) @binding(0) var<uniform> uniforms : Uniforms;
@group(0) @binding(1) var colorSampler : sampler;
@group(0) @binding(2) var colorMap : texture_2d<f32>;

// Difusa + especular (Phong) de uma luz pontual, no sistema da câmera.
fn phong(lightWorld : vec4f, lightColor : vec3f, p : vec3f, n : vec3f, v : vec3f, base : vec3f) -> vec3f {
  let lightView = (uniforms.view * lightWorld).xyz;
  let l = normalize(lightView - p);
  let nDotL = max(dot(n, l), 0.0);

  let diffuse = uniforms.kd.rgb * base * lightColor * nDotL;

  // Phong: refletido de -L em torno de N, comparado com a direção do olho.
  let r = reflect(-l, n);
  let specFactor = pow(max(dot(r, v), 0.0), uniforms.params.x);
  let specular = select(vec3f(0.0), uniforms.ks.rgb * lightColor * specFactor, nDotL > 0.0);

  return diffuse + specular;
}

@fragment
fn main(
  @location(0) uv : vec2f,
  @location(1) viewPosition : vec3f,
  @location(2) viewNormal : vec3f,
) -> @location(0) vec4f {
  let texColor = textureSample(colorMap, colorSampler, uv);
  // Cor difusa do material: sólida ou a cor amostrada da textura.
  let base = mix(uniforms.materialColor.rgb, texColor.rgb, uniforms.materialColor.a);

  // Normal interpolada, renormalizada; superfícies de dois lados (base aberta do Bunny).
  var n = normalize(viewNormal);
  let v = normalize(-viewPosition); // a câmera está na origem do sistema da câmera
  if (dot(n, v) < 0.0) {
    n = -n;
  }

  var color = uniforms.ka.rgb * base; // ambiente
  color += phong(uniforms.lightPos0, uniforms.lightColor0.rgb, viewPosition, n, v, base);
  color += phong(uniforms.lightPos1, uniforms.lightColor1.rgb, viewPosition, n, v, base);

  return vec4f(min(color, vec3f(1.0)), 1.0);
}
`;
