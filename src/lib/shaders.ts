// ============================================================
//  shaders.ts  —  Program shader GLSL (tulis manual)
// ------------------------------------------------------------
//  Bahasa: GLSL ES 3.00 (syntax `#version 300 es` untuk WebGL 2).
//  Shader adalah program kecil yang dieksekusi GPU:
//    • Vertex shader  → dijalankan untuk setiap vertex
//    • Fragment shader → dijalankan untuk setiap piksel yang ter-rasterisasi
// ============================================================

/**
 * VERTEX SHADER
 *
 * Input per-vertex (attribute):
 *   aPosition : koordinat vertex di model space
 *   aNormal   : normal vertex (arah "keluar" dari permukaan)
 *   aUV       : texture coordinate (0..1) untuk sampling heightmap & albedo
 *
 * Uniform (konstan untuk seluruh draw call):
 *   uProjection, uView, uModel : tiga matriks standar pipeline 3D
 *   uNormalMatrix              : transpose(inverse(uModel)) — transform normal
 *   uDisplacementMap           : texture grayscale heightmap
 *   uDisplacementScale         : seberapa tinggi gunung (skalar float)
 *   uHasDisplacement           : flag, belum ada heightmap maka lewati
 *
 * Output ke fragment shader (varying) di-interpolasi per piksel:
 *   vWorldPos, vNormal, vUV
 */
export const VERTEX_SHADER = /* glsl */ `#version 300 es
precision highp float;

in vec3 aPosition;
in vec3 aNormal;
in vec2 aUV;

uniform mat4 uProjection;
uniform mat4 uView;
uniform mat4 uModel;

uniform sampler2D uDisplacementMap;
uniform float     uDisplacementScale;
uniform float     uDisplacementLod;   // mipmap level untuk smoothing
uniform bool      uHasDisplacement;

out vec3 vWorldPos;
out vec2 vUV;

void main() {
  vec3 pos = aPosition;

  // ---- Displacement: sample dari mipmap level tertentu ----
  // textureLod() memaksa sample di level mipmap spesifik.
  // LOD 0 = resolusi penuh (noisy bila heightmap jauh lebih padat dari mesh).
  // LOD > 0 = sudah di-downsample/blur oleh GPU saat generateMipmap() →
  // tiap vertex sample dari area yang lebih luas → geometri lebih halus.
  if (uHasDisplacement) {
    float h = textureLod(uDisplacementMap, aUV, uDisplacementLod).r;
    pos += aNormal * (h * uDisplacementScale);
  }

  vec4 worldPos = uModel * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vUV = aUV;
  gl_Position = uProjection * uView * worldPos;
}
`;

/**
 * FRAGMENT SHADER
 *
 * Dieksekusi sekali untuk tiap piksel yang "tertutup" oleh segitiga.
 * Tugasnya: hitung warna akhir piksel.
 *
 * Model pencahayaan: Lambertian diffuse + ambient (simpel, cukup untuk
 * visual terrain + mudah dijelaskan di sidang).
 *
 *   I = k_a * light_ambient + k_d * light_diffuse * max(0, N·L)
 *
 * Dimana N = normal, L = arah ke sumber cahaya, keduanya di world space.
 */
export const FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec2 vUV;

uniform sampler2D uDisplacementMap;
uniform float     uDisplacementScale;
uniform float     uDisplacementLod;
uniform bool      uHasDisplacement;
uniform vec2      uPlaneSizeXZ;

uniform sampler2D uAlbedoMap;
uniform bool      uHasAlbedo;
uniform vec3      uFallbackColor;

uniform vec3  uLightDir;
uniform vec3  uLightColor;
uniform vec3  uAmbientColor;

out vec4 outColor;

void main() {
  // ---- Hitung normal PER-FRAGMENT dari gradient heightmap ----
  //
  // Kenapa di fragment shader, bukan vertex shader?
  //   Heightmap bromo.png 5554x5209 px, tapi mesh kita hanya 257x257 vertex.
  //   Kalau normal dihitung di vertex (66k titik), perbedaan antar vertex
  //   tetangga bisa jauh berbeda → interpolasi menghasilkan shading noisy.
  //   Di fragment (jutaan piksel) tiap piksel sample heightmap sendiri →
  //   shading halus dan akurat.
  //
  // Kita pakai LOD yang SAMA dengan displacement di vertex shader supaya
  // normal match geometri (konsisten secara fisika).
  vec3 N;
  if (uHasDisplacement) {
    vec2 texSize = vec2(textureSize(uDisplacementMap, 0));
    // Offset sampling diskalakan dengan 2^LOD supaya tetap valid di level mipmap.
    float texelScale = pow(2.0, uDisplacementLod);
    vec2 t = texelScale / texSize;

    float hL = textureLod(uDisplacementMap, vUV - vec2(t.x, 0.0), uDisplacementLod).r;
    float hR = textureLod(uDisplacementMap, vUV + vec2(t.x, 0.0), uDisplacementLod).r;
    float hD = textureLod(uDisplacementMap, vUV - vec2(0.0, t.y), uDisplacementLod).r;
    float hU = textureLod(uDisplacementMap, vUV + vec2(0.0, t.y), uDisplacementLod).r;

    // Turunan parsial di world-space (lihat catatan matematis di memori).
    float dhdx = (hR - hL) * 0.5 / t.x * uDisplacementScale / uPlaneSizeXZ.x;
    float dhdz = (hU - hD) * 0.5 / t.y * uDisplacementScale / uPlaneSizeXZ.y;

    N = normalize(vec3(-dhdx, 1.0, -dhdz));
  } else {
    N = vec3(0.0, 1.0, 0.0);
  }

  if (!gl_FrontFacing) N = -N;

  // ---- Sampling albedo ----
  vec3 albedo = uHasAlbedo
    ? texture(uAlbedoMap, vUV).rgb
    : uFallbackColor;

  // ---- Lambertian diffuse + ambient + mild backfill ----
  vec3 L = normalize(uLightDir);
  float NdotL = max(dot(N, L), 0.0);
  float backFill = max(dot(N, -L), 0.0) * 0.12;

  vec3 lighting = uAmbientColor + uLightColor * (NdotL + backFill);
  vec3 color    = albedo * lighting;

  // Gamma encode ke sRGB
  color = pow(color, vec3(1.0 / 2.2));
  outColor = vec4(color, 1.0);
}
`;

/**
 * Shader sederhana untuk gambar garis wireframe (tidak butuh lighting
 * / texture). Dipakai saat user centang "Mode Wireframe".
 */
export const LINE_VERTEX_SHADER = /* glsl */ `#version 300 es
precision highp float;

in vec3 aPosition;
in vec3 aNormal;
in vec2 aUV;

uniform mat4 uProjection;
uniform mat4 uView;
uniform mat4 uModel;
uniform sampler2D uDisplacementMap;
uniform float     uDisplacementScale;
uniform float     uDisplacementLod;
uniform bool      uHasDisplacement;

void main() {
  vec3 pos = aPosition;
  if (uHasDisplacement) {
    float h = textureLod(uDisplacementMap, aUV, uDisplacementLod).r;
    pos = pos + aNormal * (h * uDisplacementScale);
  }
  gl_Position = uProjection * uView * uModel * vec4(pos, 1.0);
}
`;

export const LINE_FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;
uniform vec3 uLineColor;
out vec4 outColor;
void main() {
  outColor = vec4(uLineColor, 1.0);
}
`;

/**
 * Shader untuk marker matahari — digambar sebagai 1 GL_POINTS vertex
 * dengan `gl_PointSize` yang diskalakan jarak ke kamera. Fragment shader
 * membentuknya jadi disk berglow (bukan kotak default).
 */
export const SUN_VERTEX_SHADER = /* glsl */ `#version 300 es
precision highp float;
in vec3 aPos;
uniform mat4 uProjection;
uniform mat4 uView;
uniform float uSize;   // ukuran piksel di layar pada jarak unit
void main() {
  vec4 viewPos = uView * vec4(aPos, 1.0);
  gl_Position = uProjection * viewPos;
  // PointSize diskalakan dengan -viewPos.z (jarak kamera) agar tetap
  // terlihat konsisten saat zoom. Kita bagi, bukan kali, karena kita
  // mau efek "atmospheric": lebih besar saat kamera dekat.
  float dist = max(1.0, -viewPos.z);
  gl_PointSize = uSize / dist;
}
`;

export const SUN_FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;
out vec4 outColor;
void main() {
  // gl_PointCoord: koordinat 0..1 dalam point sprite
  vec2 c = gl_PointCoord - vec2(0.5);
  float d = length(c);
  if (d > 0.5) discard;

  // Tiga lapis untuk halo yang jelas terlihat:
  //   core = inti putih panas
  //   body = disc kuning
  //   halo = corona menipis ke tepi
  float core = smoothstep(0.12, 0.00, d);
  float body = smoothstep(0.28, 0.05, d);
  float halo = smoothstep(0.50, 0.15, d);

  vec3 warm = vec3(1.00, 0.80, 0.35);
  vec3 hot  = vec3(1.00, 1.00, 0.95);
  vec3 col  = mix(warm, hot, core);

  // Alpha: core solid, halo tipis → additive blending jadi kayak matahari asli
  float alpha = max(body * 0.9, halo * 0.6);
  outColor = vec4(col * (0.6 + body * 0.8), alpha);
}
`;
