import common from './scene.common.js';

/**
 * Fragment shader: Phong por fragmento no espaço do mundo, duas luzes pontuais.
 *   I = ka * Ia * kd  +  sum_i Ci * ( kd * max(N.L, 0) + ks * max(R.V, 0)^n )
 *   R = reflect(-L, N)
 * kd = cor sólida do material ou texel da textura (chão).
 * Os cálculos são feitos em espaço linear; o resultado é codificado em sRGB no final.
 */
export default /* wgsl */ `
${common}

@group(1) @binding(1) var texSampler : sampler;
@group(1) @binding(2) var albedoMap : texture_2d<f32>;

fn toLinear(c : vec3f) -> vec3f {
  return pow(c, vec3f(2.2));
}

fn phongLight(
  n : vec3f, v : vec3f, p : vec3f,
  lightPos : vec3f, lightColor : vec3f,
  kd : vec3f, ks : f32, shininess : f32,
) -> vec3f {
  let l = normalize(lightPos - p);
  let diffuse = max(dot(n, l), 0.0);

  var specular = 0.0;
  if (diffuse > 0.0) {
    let r = reflect(-l, n);
    specular = pow(max(dot(r, v), 0.0), shininess);
  }
  return lightColor * (kd * diffuse + vec3f(ks * specular));
}

@fragment
fn main(fin : VSOut) -> @location(0) vec4f {
  // Amostra sempre (fluxo uniforme); a textura é sRGB, então o texel já vem linear.
  let texel = textureSample(albedoMap, texSampler, fin.uv).rgb;
  let kd = mix(toLinear(obj.baseColor.rgb), texel, obj.material.z);

  let ks = obj.material.x;
  let shininess = obj.material.y;
  let ka = obj.material.w;

  // Normal interpolada deve ser renormalizada por fragmento.
  let n = normalize(fin.worldNormal);
  let v = normalize(scene.cameraPos.xyz - fin.worldPos);

  var color = ka * scene.ambient.rgb * kd;
  color += phongLight(n, v, fin.worldPos, scene.lightPos0.xyz, scene.lightColor0.rgb, kd, ks, shininess);
  color += phongLight(n, v, fin.worldPos, scene.lightPos1.xyz, scene.lightColor1.rgb, kd, ks, shininess);

  let encoded = pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
  return vec4f(encoded, 1.0);
}
`;