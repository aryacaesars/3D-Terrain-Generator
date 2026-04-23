# Web-Based 3D Terrain Generator

Generator terrain 3D interaktif berbasis web yang mengubah heightmap grayscale menjadi pegunungan 3D secara real-time di browser. Dibangun dengan **Raw WebGL 2** — tanpa library 3D apapun.

## Daftar Isi

- [Preview](#preview)
- [Fitur](#fitur)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Cara Pakai](#cara-pakai)
- [Struktur Proyek](#struktur-proyek)
- [Arsitektur Rendering](#arsitektur-rendering)
- [Modul-Modul Inti](#modul-modul-inti)
- [Matematika di Balik Layar](#matematika-di-balik-layar)
- [Fitur Aplikasi (Detail)](#fitur-aplikasi-detail)
- [Optimasi Performa](#optimasi-performa)
- [Export Formats](#export-formats)
- [Browser Support](#browser-support)
- [Validasi & Testing](#validasi--testing)
- [Referensi](#referensi)
- [License](#license)

---

## Preview

Upload gambar heightmap (grayscale, putih = tinggi, hitam = rendah) → kontrol ketinggian, pencahayaan matahari, smoothness → export ke `.obj` atau `.png`.

## Fitur

- 🏔️ **Displacement mapping** real-time di GPU (vertex shader)
- 💡 **Pencahayaan matahari** dengan compass SVG interaktif + slider azimuth/elevation/intensitas
- ☀️ **Marker matahari 3D** di scene (GL_POINTS dengan glow shader)
- 🎮 **Orbit camera** penuh: rotate, pan, zoom — support mouse & touch (pinch zoom di mobile)
- 🕸️ **Wireframe mode** (toggle switch)
- 📱 **Responsive & adaptive** — mobile pakai preset ringan, desktop pakai preset maksimum
- 📤 **Export** ke `.obj` (dengan baked vertex colors → kompatibel Blender, MeshLab, Sketchfab, dll) dan `.png` (screenshot)
- ⚡ **Bundle kecil** — 31 KB (gzip ~10 KB), zero dependency 3D

## Tech Stack

| Layer | Pilihan |
|---|---|
| Framework web | [Astro 5](https://astro.build) |
| Styling | [Tailwind CSS v4](https://tailwindcss.com) |
| 3D Engine | **Raw WebGL 2 API** (= OpenGL ES 3.0) — tidak ada Three.js / Babylon / gl-matrix |
| Bahasa | TypeScript 5.7 |
| Shader | GLSL ES 3.00 (`#version 300 es`) |

Semua pipeline grafika ditulis manual: matematika matriks 4×4, generator plane, shader vertex & fragment, orbit camera, touch gesture handler — semuanya dari nol.

### Statistik Kode

| Metric | Nilai |
|---|---|
| Total baris kode | 2.453 |
| File TypeScript (logika) | 6 (1.899 baris) |
| File Astro (UI) | 1 (554 baris) |
| Shader GLSL | 5 program (3 pasang VS+FS) |
| Bundle size production | ~31 KB (gzip ~10 KB) |
| Dependency 3D | **0** |

## Getting Started

### Prasyarat
- Node.js ≥ 20
- npm ≥ 10
- Browser modern dengan WebGL 2 (Chrome, Firefox, Safari 15+, Edge)

### Install & Jalankan

```bash
npm install
npm run dev
```

Buka [http://localhost:4321](http://localhost:4321) di browser.

### Build Produksi

```bash
npm run build      # output di dist/
npm run preview    # preview hasil build
```

Output statis — bisa langsung deploy ke Vercel, Netlify, GitHub Pages, atau server apapun.

### Akses dari HP (untuk testing)

```bash
npm run dev -- --host 0.0.0.0
```

Cek IP laptop dengan `hostname -I`, lalu di HP buka `http://<IP_LAPTOP>:4321` (pastikan terhubung WiFi yang sama).

## Cara Pakai

1. **Upload heightmap** — klik slot "Heightmap" di sidebar, pilih file `.png` grayscale. Bisa pakai sample di `public/samples/heightmap.png` atau export dari [Tangram Heightmapper](https://tangrams.github.io/heightmapper/).
2. **Atur ketinggian** — slider "Ketinggian" kontrol seberapa tinggi gunung terangkat.
3. **Atur kehalusan** — slider "Kehalusan" pakai mipmap LOD untuk smooth noise micro-detail.
4. **Atur matahari** — drag titik matahari di compass SVG untuk ubah azimuth + elevation sekaligus, atau pakai slider untuk fine-tune. Marker matahari 3D di scene ikut bergerak real-time.
5. **Toggle wireframe** — lihat struktur segitiga mesh.
6. **Export** — tombol "3D .obj" download file 3D, tombol "Gambar .png" download screenshot.

### Kontrol Kamera

| Input | Aksi |
|---|---|
| Drag kiri (mouse) / 1 jari (touch) | Orbit/rotate kamera |
| Drag kanan (mouse) / 2 jari (touch) | Pan (geser titik fokus) |
| Scroll (mouse) / pinch (touch) | Zoom in/out |

## Struktur Proyek

```
.
├── public/
│   └── samples/heightmap.png    ← sample heightmap fraktal
├── src/
│   ├── styles/global.css
│   ├── layouts/Layout.astro
│   ├── pages/index.astro
│   ├── components/
│   │   └── TerrainGenerator.astro   ← UI + event wiring
│   └── lib/
│       ├── mat4.ts              ← matriks 4×4 (perspective, lookAt, invert, …)
│       ├── geometry.ts          ← plane grid generator
│       ├── shaders.ts           ← GLSL source (vertex + fragment)
│       ├── webgl-utils.ts       ← helper low-level (compile, buffer, texture)
│       ├── orbit-camera.ts      ← kamera dari event mouse/touch
│       └── terrain.ts           ← orchestrator utama
└── README.md                    ← file ini
```

Pemisahan modul mengikuti **Single Responsibility Principle**: tiap file punya satu concern.

### Diagram Arsitektur

```
┌────────────────────────────────────────────────┐
│                Astro (Static)                  │
│  ┌─────────────────────────────────────────┐   │
│  │  index.astro (Layout + Component)       │   │
│  │   └─ TerrainGenerator.astro (UI + JS)   │   │
│  │        ├─ Sidebar (HTML/Tailwind)       │   │
│  │        ├─ <canvas> (fullscreen)         │   │
│  │        └─ <script> → TerrainScene       │   │
│  └─────────────────────────────────────────┘   │
│                      │                         │
│                      ▼                         │
│  ┌─────────────────────────────────────────┐   │
│  │  TerrainScene (terrain.ts)              │   │
│  │   Orchestrator:                         │   │
│  │    ├─ mat4.ts      (matrix math)        │   │
│  │    ├─ geometry.ts  (plane generator)    │   │
│  │    ├─ shaders.ts   (GLSL sources)       │   │
│  │    ├─ webgl-utils  (GL helpers)         │   │
│  │    └─ orbit-camera (input handlers)     │   │
│  └─────────────────────────────────────────┘   │
│                      │                         │
│                      ▼                         │
│  ┌─────────────────────────────────────────┐   │
│  │    Raw WebGL 2 API (Browser GPU)        │   │
│  └─────────────────────────────────────────┘   │
└────────────────────────────────────────────────┘
```

## Arsitektur Rendering

### Pipeline Per-Frame (60 fps)

Setiap frame, method `render()` di `terrain.ts` menjalankan enam langkah:

```
1. Update view matrix   ── dari state orbit camera (yaw, pitch, distance, target)
     │
     ▼
2. Hitung light vector  ── konversi (azimuth°, elevation°) → (Lx, Ly, Lz)
     │
     ▼
3. gl.clear(COLOR|DEPTH) ── kosongkan framebuffer + z-buffer
     │
     ▼
4. drawSolid() / drawWireframe()
     │   ├─ gl.useProgram(solidProgram)
     │   ├─ gl.bindVertexArray(solidVAO)
     │   ├─ Upload uniforms: projection, view, model,
     │   │    displacementMap, lighting
     │   └─ gl.drawElements(TRIANGLES, 131 072, UNSIGNED_INT, 0)
     │        ▼ GPU jalankan:
     │        ├─ Vertex shader × 66 049 vertex
     │        │    (sample heightmap, displace Y, transform ke clip space)
     │        └─ Fragment shader × N pixel per triangle
     │             (sample heightmap 4× untuk gradient → normal
     │              → dot(N, lightDir) → diffuse + ambient → output RGB)
     │
     ▼
5. drawSun() ── 1 vertex GL_POINTS untuk marker matahari 3D
                dengan additive blending + custom fragment shader glow
```

### Pipeline Data: dari Heightmap ke Pixel

```
heightmap.png (file user)
    │
    │  [ loadImage → HTMLImageElement ]
    ▼
[CPU side]
    ├─ createTextureFromImage() → gl.texImage2D()  → WebGLTexture (GPU)
    └─ imageToImageData()        → canvas.getImageData() → ImageData (RAM)
                                                          [untuk export OBJ]
    │
    ▼
[GPU side - Vertex Shader]
    for each vertex (aUV):
        h = textureLod(uDisplacementMap, aUV, uDisplacementLod).r
        pos.y += h * uDisplacementScale  ← ini inti "terrain"
    output: gl_Position, vUV, vWorldPos
    │
    ▼
[GPU side - Fragment Shader, per piksel]
    sample 4 tetangga UV → hitung gradient (dhdx, dhdz)
    normal = normalize(-dhdx, 1, -dhdz)
    NdotL = max(dot(normal, lightDir), 0)
    color = fallbackColor * (ambient + sunColor * NdotL)
    gamma encode → outColor
    │
    ▼
[Layar]
```

## Modul-Modul Inti

### `mat4.ts` — Matematika Matriks 4×4

Menyediakan semua operasi matriks yang dibutuhkan pipeline 3D (perspective projection, view transform, normal matrix).

**Format penyimpanan**: `Float32Array` panjang 16 dengan **column-major order** (konvensi OpenGL):

```
Indeks di array:        Posisi matematis (row, col):
[ 0  4  8 12 ]          [ m00 m01 m02 m03 ]
[ 1  5  9 13 ]    =     [ m10 m11 m12 m13 ]
[ 2  6 10 14 ]          [ m20 m21 m22 m23 ]
[ 3  7 11 15 ]          [ m30 m31 m32 m33 ]
```

**Fungsi yang diekspor**:

| Fungsi | Tujuan |
|---|---|
| `identity()` | Matriks identitas 4×4 |
| `multiply(a, b)` | a × b (non-komutatif!) |
| `perspective(fovy, aspect, near, far)` | Matriks proyeksi perspektif |
| `lookAt(eye, target, up)` | Matriks view dari posisi kamera |
| `translation(x, y, z)` | Matriks translasi |
| `rotationX(rad)`, `rotationY(rad)` | Rotasi sumbu |
| `invert(m)` | Invers matriks via Cramer's rule |
| `transpose(m)` | Tukar baris-kolom |
| `normalMatrix(model)` | transpose(invert(model)) untuk transform normal |

### `geometry.ts` — Generator Plane Manual

Membuat grid plane datar yang akan di-displace jadi terrain.

**Input**: `createPlane(size, segments)`
**Output**: 4 Float32Array (positions, normals, uvs) + 2 Uint32Array (triangleIndices, lineIndices)

**Cara kerja** (nested loop 2D):

```
for row in 0..segments+1:
    z = -halfSize + row * step
    v = 1 - row/segments          ← v di-INVERSE untuk match konvensi texture
    for col in 0..segments+1:
        x = -halfSize + col * step
        u = col/segments

        write position = (x, 0, z)
        write normal   = (0, 1, 0)    ← semua menghadap +Y
        write uv       = (u, v)
```

**Triangulasi per quad** (setiap quad di-split jadi 2 segitiga):

```
    tl ─── tr       Segitiga A: bl → tr → br
    │    ╱ │        Segitiga B: bl → tl → tr
    │  ╱   │
    │╱     │        Winding CCW dilihat dari +Y
    bl ─── br       → front face menghadap ke atas
```

**Kenapa 256 segments (atau 384 di desktop)?**
- 256 → 257 × 257 = **66 049 vertex**, 131 072 segitiga
- 384 → 385 × 385 = **148 225 vertex**, 294 912 segitiga
- **Resolusi mesh ≠ resolusi texture**. Heightmap boleh 2048×2048 — GPU sampling mengisi detail antar vertex melalui texture filtering, kita tidak perlu 1 vertex per pixel.

### `shaders.ts` — Program GLSL

File ini berisi string source GLSL untuk **5 shader** (3 program):

| Program | Vertex shader | Fragment shader | Kegunaan |
|---|---|---|---|
| **Solid** | `VERTEX_SHADER` | `FRAGMENT_SHADER` | Render terrain utuh dengan lighting |
| **Line** | `LINE_VERTEX_SHADER` | `LINE_FRAGMENT_SHADER` | Wireframe mode |
| **Sun** | `SUN_VERTEX_SHADER` | `SUN_FRAGMENT_SHADER` | Marker matahari 3D |

#### Vertex Shader Solid

Input:
```glsl
in vec3 aPosition;  // posisi model space
in vec3 aNormal;    // normal base plane (0, 1, 0)
in vec2 aUV;        // koordinat tekstur (0..1)
```

Uniforms:
```glsl
uniform mat4 uProjection, uView, uModel;
uniform sampler2D uDisplacementMap;
uniform float     uDisplacementScale;
uniform float     uDisplacementLod;   // mipmap level untuk smoothing
uniform bool      uHasDisplacement;
```

Main logic:
```glsl
if (uHasDisplacement) {
    float h = textureLod(uDisplacementMap, aUV, uDisplacementLod).r;
    pos += aNormal * (h * uDisplacementScale);
}
vec4 worldPos = uModel * vec4(pos, 1.0);
gl_Position = uProjection * uView * worldPos;
```

Tiga transformasi: `model space → world space → view space → clip space`.

#### Fragment Shader Solid

Menghitung warna tiap piksel. Dua tahap utama:

**1. Normal dari gradient heightmap** (bukan dari vertex — lebih halus per-pixel):

```glsl
vec2 texSize = vec2(textureSize(uDisplacementMap, 0));
float texelScale = pow(2.0, uDisplacementLod);
vec2 t = texelScale / texSize;

float hL = textureLod(uDisplacementMap, vUV - vec2(t.x, 0), uDisplacementLod).r;
float hR = textureLod(uDisplacementMap, vUV + vec2(t.x, 0), uDisplacementLod).r;
float hD = textureLod(uDisplacementMap, vUV - vec2(0, t.y), uDisplacementLod).r;
float hU = textureLod(uDisplacementMap, vUV + vec2(0, t.y), uDisplacementLod).r;

float dhdx = (hR - hL) * 0.5 / t.x * uDisplacementScale / uPlaneSize;
float dhdz = (hU - hD) * 0.5 / t.y * uDisplacementScale / uPlaneSize;

N = normalize(vec3(-dhdx, 1.0, -dhdz));
```

**2. Lambertian diffuse + ambient**:

```glsl
if (!gl_FrontFacing) N = -N;   // 2-sided lighting
float NdotL = max(dot(N, L), 0.0);
float backFill = max(dot(N, -L), 0.0) * 0.12;  // fill cahaya dari belakang
vec3 lighting = uAmbientColor + uLightColor * (NdotL + backFill);
vec3 color    = albedo * lighting;
color = pow(color, vec3(1.0 / 2.2));  // gamma encode sRGB
```

### `webgl-utils.ts` — Helper Low-Level

Helper tipis di atas API WebGL 2 mentah. Bukan library — hanya merapikan boilerplate.

| Fungsi | Guna |
|---|---|
| `compileShader(gl, type, source)` | Compile + error reporting yang jelas |
| `createProgram(gl, vs, fs)` | Compile & link dalam 1 panggilan |
| `getUniformLocations(gl, program, names[])` | Cache uniform location sekali di init (optimasi) |
| `createFloatBuffer(gl, data)` | Upload vertex buffer (`ARRAY_BUFFER`) |
| `createIndexBuffer(gl, data)` | Upload index buffer (`ELEMENT_ARRAY_BUFFER`) |
| `setupAttrib(gl, loc, buffer, size)` | Hubungkan attribute shader ke buffer |
| `createTextureFromImage(gl, image, kind, maxSize)` | Upload HTMLImage dengan **auto-downscale** untuk kompatibilitas mobile |
| `loadImage(url)` | Promise-based image loading |

**Auto-downscale**: jika image > `maxSize` (default 2048, desktop 4096, mobile 1024), gambar di-resize via offscreen canvas dulu sebelum di-upload. Ini mencegah `generateMipmap` silent-fail pada GPU mobile yang punya batas `MAX_TEXTURE_SIZE` lebih kecil.

### `orbit-camera.ts` — Kamera Manual

**Representasi kamera**: koordinat **spherical**, bukan Cartesian langsung:

```
distance  : jarak kamera ke titik target
yaw       : sudut horizontal (radian), 0 = menghadap +Z
pitch     : sudut vertikal (radian), 0 = horizon, +π/2 = lurus atas
target    : titik fokus 3D (biasanya (0,0,0))
```

**Konversi ke posisi Cartesian**:
```ts
eye.x = target.x + distance * cos(pitch) * sin(yaw)
eye.y = target.y + distance * sin(pitch)
eye.z = target.z + distance * cos(pitch) * cos(yaw)
```

**Input gestures**:

| Input | Aksi |
|---|---|
| Mouse left-drag | Rotate (ubah yaw & pitch) |
| Mouse right-drag | Pan (geser target) |
| Mouse wheel | Zoom (ubah distance) |
| Touch 1 jari | Rotate |
| Touch 2 jari drag | Pan (midpoint) + pinch zoom (jarak antar jari) |

**Pan math**: hitung basis kamera (right, up dalam world space) lewat cross product, lalu geser `target` di bidang kamera:
```ts
right = normalize(cross(forward, worldUp))
up    = cross(right, forward)
target += -right * dx + up * dy   // scaled dengan distance
```

### `terrain.ts` — Orchestrator

File terbesar (~750 baris). Kelas `TerrainScene` mengelola seluruh lifecycle aplikasi:

```
class TerrainScene {
    constructor(container, options?)

    // Public API:
    loadHeightmap(file)
    clearHeightmap()
    loadColorTexture(file)
    clearColorTexture()
    setDisplacementScale(v)
    setSmoothness(v)
    setSunAzimuth(deg), setSunElevation(deg)
    setSunIntensity(v), setAmbientIntensity(v)
    setWireframe(enabled)
    exportOBJ() → string
    downloadOBJ(filename)
    downloadPNG(filename)
    dispose()

    // Private:
    - tier detection (mobile/desktop)
    - shader compilation
    - VAO/VBO setup untuk solid, line, sun
    - RAF loop
    - resize observer
    - draw solid / wireframe / sun
}
```

**Adaptive tier**:
```ts
const TIER_PRESETS = {
  mobile:  { segments: 128, pixelRatioCap: 1.5, maxTextureSize: 1024 },
  desktop: { segments: 384, pixelRatioCap: 2,   maxTextureSize: 4096 },
};

function detectTier() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small  = window.innerWidth < 900;
  return coarse && small ? 'mobile' : 'desktop';
}
```

Deteksi pakai media query `pointer: coarse`, bukan user-agent sniffing. Lebih reliable: dia menanyakan "apa alat input utama?" (jari vs mouse).

## Matematika di Balik Layar

### Displacement Mapping

**Rumus dasar**:
```
P_displaced(u, v) = P_base(u, v) + N_base * (h(u, v) * scale)
```
- `P_base` = posisi vertex di plane datar
- `N_base` = normal base (selalu (0, 1, 0) untuk plane horizontal)
- `h(u, v)` = nilai heightmap di koordinat UV, 0..1
- `scale` = slider "Ketinggian"

Karena `N_base = (0, 1, 0)`, hasilnya: `P.y += h * scale`. Yang kompleks adalah **dilakukan paralel untuk 66K+ vertex di GPU**.

**Kompleksitas**: O(n) dengan n = jumlah vertex. GPU menjalankan vertex shader secara paralel.

### Normal dari Gradient Heightmap

Permukaan terrain adalah graph fungsi `y = h(u, v) * scale`. Parametrisasi posisi:
```
P(u, v) = ((u - 0.5) * size, h(u,v) * scale, (v - 0.5) * size)
```

Turunan parsial:
```
∂P/∂u = (size, (∂h/∂u) * scale, 0)
∂P/∂v = (0, (∂h/∂v) * scale, size)
```

Normal = cross product:
```
N ∝ ∂P/∂u × ∂P/∂v = (-∂h/∂u * scale * size, size², -∂h/∂v * scale * size)
```

Setelah normalisasi dan penyederhanaan:
```
N = normalize(-dh/dx, 1, -dh/dz)   dimana  dh/dx = (∂h/∂u) * scale / size
```

**Aproksimasi central difference** (sampling 4 tetangga pixel):
```
∂h/∂u ≈ (h(u+texel, v) - h(u-texel, v)) / (2 * texel)
∂h/∂v ≈ (h(u, v+texel) - h(u, v-texel)) / (2 * texel)
```

### Lambertian Diffuse Lighting

Model pencahayaan klasik Lambert:
```
I_diffuse = k_d * light_color * max(0, N · L)
```
- `N` = normal permukaan (unit vector)
- `L` = vektor ke arah cahaya (unit vector)
- `N · L` (dot product) = cosinus sudut antara N dan L
- `max(0, ...)` = permukaan yang menghadap menjauhi cahaya tetap 0 (tidak "negatif lit")

Total lighting = ambient + diffuse + backfill:
```
I_total = ambient_color + light_color * (N·L + 0.12 * N·(-L))
color_final = albedo * I_total
```

Backfill 12% meniru scattering atmosfer — sisi gelap tetap terlihat, tidak pitch black.

### Light Direction dari (Azimuth, Elevation)

Slider UI pakai azimuth (°) dan elevation (°) — lebih intuitif daripada XYZ langsung. Konversi ke vektor 3D:
```ts
az_rad = azimuth * π / 180
el_rad = elevation * π / 180
cosEl  = cos(el_rad)

lightDir.x = sin(az_rad) * cosEl
lightDir.y = sin(el_rad)
lightDir.z = cos(az_rad) * cosEl
```

Dengan konvensi:
- azimuth = 0° → matahari dari +Z (utara compass)
- azimuth = 90° → dari +X (timur)
- elevation = 0° → horizon
- elevation = 90° → zenith (lurus atas)

### Matriks Perspektif

Matriks 4×4 column-major untuk proyeksi perspektif dengan FOV vertikal `fovy`:
```
f = 1 / tan(fovy / 2)

⎡ f/aspect   0        0                    0                ⎤
⎢ 0          f        0                    0                ⎥
⎢ 0          0        (far+near)/(near-far) (2*far*near)/(near-far) ⎥
⎣ 0          0        -1                   0                ⎦
```

Kolom keempat baris ke-3 = `-1` yang menandai perspective divide: setelah dikalikan ke `(x, y, z, 1)`, komponen `w` output = `-z`. Hardware kemudian otomatis membagi `(x, y, z) / w` → titik jauh jadi lebih dekat ke origin clip space → tampak kecil.

### Koordinat Spherical Kamera

Camera orbit memakai (distance, yaw, pitch, target):
```
eye = target + distance * (cos(pitch) sin(yaw),
                          sin(pitch),
                          cos(pitch) cos(yaw))
```

Pitch di-clamp ke (-π/2 + 0.05, +π/2 - 0.05) agar tidak "flip" saat melewati kutub (gimbal lock pada lookAt).

## Fitur Aplikasi (Detail)

### UI Sidebar
Panel glass-morphism mengambang di kiri desktop, slide-in dari kiri di mobile. Berisi:

- **Heightmap upload** — dengan tombol × clear
- **Slider Ketinggian** (0–10) — `setDisplacementScale`
- **Slider Kehalusan** (0–5) — `setSmoothness` → mipmap LOD
- **Section Pencahayaan**:
  - Compass SVG interaktif (96×96 px)
  - Slider Arah matahari (0–360°)
  - Slider Ketinggian matahari (5–90°)
  - Slider Intensitas matahari (0–3)
  - Slider Ambient (0–2)
- **Toggle Wireframe** (switch iOS-style)
- **Tombol Export**: 3D (.obj) + Gambar (.png)

### Compass Matahari Interaktif

SVG view top-down bola langit:
- **Pusat** = zenith (matahari tepat di atas, elevation 90°)
- **Tepi lingkaran** = horizon (elevation 5° minimum)
- **Arah** = azimuth (N di atas, T di kanan, S di bawah, B di kiri)

**Drag mathematics**:
```ts
dx = mouseX_in_svg - 50        // SVG viewBox 100x100, pusat (50, 50)
dy = mouseY_in_svg - 50
r  = min(44, √(dx² + dy²))     // clamp ke radius 44

azimuth   = atan2(dx, -dy) * 180 / π   // negasi dy karena SVG Y↓
elevation = 90 * (1 - r/44)
```

Dua arah binding: drag compass → update slider & state, slider berubah → compass ikut bergerak.

### Marker Matahari 3D di Scene

Satu vertex `GL_POINTS` dengan posisi `lightDir × 22` (22 unit dari origin), digambar pakai shader terpisah:

**Vertex shader**:
```glsl
vec4 viewPos = uView * vec4(aPos, 1.0);
gl_Position = uProjection * viewPos;
float dist = max(1.0, -viewPos.z);
gl_PointSize = uSize / dist;   // inverse-distance scaling
```

**Fragment shader**: bentuk point sprite dari kotak default jadi disk berglow dengan tiga layer (core, body, halo) via `gl_PointCoord` + `discard`.

Rendering: `gl.enable(BLEND); gl.blendFunc(SRC_ALPHA, ONE)` (additive) + `gl.depthMask(false)` agar glow tidak menggelapkan latar dan tidak menulis depth.

### Wireframe Mode

Toggle switch. Saat aktif, render pakai program berbeda (`lineProgram`) + index buffer terpisah (`lineIndexBuffer`) dengan primitive `gl.LINES`. Index buffer untuk garis dibuat di `createPlane` — iterasi horizontal & vertical edge.

### Kontrol Mouse & Touch

Touch handler dipasang dengan `{ passive: false }` di touchstart/touchmove → bisa `preventDefault()` untuk blok native scroll/pinch-zoom browser.

### Responsive Mobile

Sidebar mobile (breakpoint `< md = 768px`):
- Default hidden (`-translate-x-full`)
- Tombol hamburger fixed di pojok kiri atas
- Backdrop semi-transparent saat sidebar terbuka
- Tap backdrop atau tombol × untuk menutup
- Lebar 85vw (max 20rem)
- Pakai `h-dvh` (dynamic viewport height) — menyesuaikan dengan URL bar Safari iOS

### Adaptive Performance Tier

Di-log di console saat init:
```
[TerrainScene] init OK {
  tier: "mobile",
  vertices: 16641,
  segments: 128,
  pixelRatioCap: 1.5,
  textureMaxSize: 1024,
  glVersion: "WebGL 2.0 ...",
  renderer: "Adreno (TM) 640",
  gpuMaxTextureSize: 16384
}
```

### Export OBJ (dengan Baked Vertex Color)

**Pipeline export**:

1. **Ambil data heightmap di CPU** — pakai `ImageData` yang disimpan saat upload (melalui offscreen canvas `getImageData`). Maksimum 1024×1024 untuk memory efficiency.

2. **Iterasi semua vertex, hitung**:
   - Posisi displaced: `P.y += sample(u, v) * scale`
   - Normal: sama dengan logika fragment shader (gradient 4 tetangga) tapi di JavaScript

3. **Bake lighting ke vertex color** — penting supaya terlihat di viewer yang tidak support material:
   ```ts
   NdotL = max(0, N · L)
   color_baked = albedo * (ambient + sunColor * NdotL)
   color_srgb  = pow(color_baked, 1/2.2)
   ```
   Tulis sebagai `v x y z r g b` (extension OBJ yang disupport Blender, MeshLab, 3dviewer.net, f3d).

4. **UV flip** — OBJ pakai `v=0 di bawah` konvensi, kita pakai `v=0 di atas` (untuk flipY texture). Export dengan `vt u (1-v)`.

5. **Output string**, wrap di `Blob`, trigger download via `<a href="..." download>`.

**Kompatibilitas viewer**:
| Viewer | Posisi + normal | Vertex color | UV |
|---|---|---|---|
| Blender | ✅ | ✅ | ✅ |
| MeshLab | ✅ | ✅ | ✅ |
| 3dviewer.net | ✅ | ✅ | ✅ |
| Microsoft 3D Viewer | ✅ | ⚠️ | ✅ |
| Sketchfab | ✅ | ✅ | ✅ |
| f3d/Exhibit | ✅ | ⚠️ | ✅ |

### Export PNG

Screenshot canvas saat ini. Require `preserveDrawingBuffer: true` di context creation.

Implementation:
```ts
downloadPNG(filename) {
  this.render();                              // force frame terbaru
  this.canvas.toBlob((blob) => {
    triggerDownload(blob, filename);
  }, 'image/png');
}
```

Resolusi output = `canvas.width × canvas.height` (termasuk DPR scaling) → typically 2× viewport logical di Retina.

## Optimasi Performa

### Mipmap LOD untuk Smoothing

Heightmap besar (5554×5209 px) punya detail sub-pixel yang bikin displacement noisy jika di-sample di level 0. Solusi: `textureLod(map, uv, LOD)` sample dari level mipmap lebih rendah (pre-downsampled oleh GPU saat `generateMipmap`).

- LOD 0 = resolusi penuh, detail maksimum (bisa noisy)
- LOD 1 = 1/2 resolusi per sisi (1/4 pixel total)
- LOD 2 = 1/4 per sisi
- Dst.

Expose slider "Kehalusan" (0–5) untuk kontrol user.

### Per-Fragment vs Per-Vertex Normal

Normal dihitung di **fragment shader**, bukan vertex shader. Alasan:
- Heightmap 5554×5209 pixel, mesh 257×257 vertex — resolusi jauh berbeda
- Normal di vertex = 66K sample → interpolasi linear antar vertex di rasterizer → shading "tangga" (Gouraud-like artifacts)
- Normal di fragment = jutaan sample per piksel → shading halus (Phong-like)

Cost: 4 texture sample per fragment × ~2M fragment/frame = 8M lookups. GPU modern handle dengan mudah.

### Adaptive Tier (Mobile/Desktop)

| Parameter | Mobile | Desktop | Cost reduction mobile |
|---|---|---|---|
| Vertex count | 17K | 148K | **8.7×** lebih ringan |
| Fragment count @ 1080p | 2.6M | 5.2M | **2×** lebih ringan |
| Texture memory | 4 MB (1024²) | 64 MB (4096²) | **16×** lebih hemat |

### VAO (Vertex Array Object)

Setiap program shader punya VAO sendiri yang "membekukan" konfigurasi attribute binding. Tiap frame hanya panggil `gl.bindVertexArray(vao)` — jauh lebih efisien daripada setup ulang 3 attribute pointer tiap frame.

### Uniform Location Caching

`gl.getUniformLocation()` di-panggil sekali di init untuk tiap uniform, hasilnya di-cache. Loop render langsung pakai pointer cached. Saving: ratusan function call per frame.

### Re-used Matrix Buffers

`this.projection`, `this.view`, `this.model` di-alokasi sekali. Setiap frame di-overwrite in-place, bukan create new Float32Array. Menghindari pressure GC.

## Export Formats

### `.obj` (Wavefront)
- Format 3D paling universal — bisa dibuka di Blender, MeshLab, Unity, 3ds Max, Sketchfab, [3dviewer.net](https://3dviewer.net), dll
- **Baked vertex colors** — shading dengan sun setting saat export disimpan sebagai warna per-vertex, jadi terrain tetap terlihat ber-shading walau viewer tidak apply lighting
- Include: posisi, UV, normal per-vertex + face indices

### `.png` (Screenshot)
- Snapshot canvas dengan resolusi full (termasuk DPR scaling, typically 2× viewport di Retina)
- Antialiased MSAA

## Browser Support

| Browser | Versi Minimum | Status |
|---|---|---|
| Chrome | 70+ | ✅ Full |
| Firefox | 70+ | ✅ Full |
| Safari | 15+ | ✅ Full |
| Edge | 79+ | ✅ Full |
| Safari iOS | 15+ | ✅ Full (touch gestures) |
| Chrome Android | 70+ | ✅ Full (touch gestures) |

Butuh WebGL 2 — browser yang lebih lama (IE, Safari < 15) tidak didukung.

### Performance Tips

- Gambar heightmap besar (> 4K px) otomatis di-downscale saat upload untuk stabilitas GPU mobile
- Slider "Kehalusan" pakai mipmap level — turunkan LOD untuk detail lebih tajam, naikkan untuk permukaan lebih smooth
- Di mobile, batas bawah segment 128 sudah cukup untuk visual yang baik tanpa bikin HP kepanasan

## Validasi & Testing

### Checklist Visual

- [ ] Tanpa upload apapun: plane abu miring terlihat dengan shading halus
- [ ] Upload heightmap `public/samples/heightmap.png`: pegunungan fraktal muncul
- [ ] Geser slider "Ketinggian" 0 → 5: gunung tumbuh proporsional
- [ ] Geser slider "Kehalusan" 0 → 5: detail mikro berkurang, bentuk makro tetap
- [ ] Drag di compass matahari: sudut matahari berubah, shading terrain ikut update real-time
- [ ] Marker matahari kuning di scene bergerak sesuai compass
- [ ] Toggle Wireframe: tampilan berubah jadi jaring kawat
- [ ] Drag kiri: kamera orbit; drag kanan: pan; scroll: zoom
- [ ] HP: hamburger muncul, sidebar slide dari kiri; 1 jari rotate, 2 jari pan+pinch

### Validasi Export

- [ ] Klik "Export 3D (.obj)" → file `<nama>.obj` ter-download
- [ ] Buka di https://3dviewer.net → terrain muncul dengan shading (vertex color)
- [ ] Klik "Gambar (.png)" → screenshot sesuai tampilan canvas saat ini
- [ ] Resolusi PNG match `canvas.width × canvas.height`

### Validasi Performance

Buka DevTools → Performance tab → record 5 detik sambil orbit kamera:
- Desktop: harus konsisten 60 fps
- Mobile: minimal 30 fps (ideal 60)

### Validasi Teknis (Console)

```
F12 → Console → reload
Expected output:
  [TerrainScene] init OK { tier, vertices, segments, renderer, ... }
  Tidak ada error merah
```

## Referensi

### Spesifikasi & Dokumentasi
- [WebGL 2.0 Specification](https://registry.khronos.org/webgl/specs/latest/2.0/) — Khronos Group
- [OpenGL ES 3.0 Specification](https://registry.khronos.org/OpenGL/specs/es/3.0/es_spec_3.0.pdf)
- [GLSL ES 3.00 Language Specification](https://registry.khronos.org/OpenGL/specs/es/3.0/GLSL_ES_Specification_3.00.pdf)
- [Wavefront .obj File Format](https://en.wikipedia.org/wiki/Wavefront_.obj_file)

### Tools & Sumber Data
- [Tangram Heightmapper](https://tangrams.github.io/heightmapper/) — export heightmap real-world
- [3D Viewer Online](https://3dviewer.net) — test hasil export OBJ
- [Blender](https://www.blender.org/) — inspeksi detail hasil export

### Konsep yang Direferensi
- **Lambertian Reflectance** (1760, Johann Heinrich Lambert) — model diffuse lighting klasik
- **Phong Shading** (1975, Bui Tuong Phong) — per-fragment normal interpolation
- **Mipmap** (1983, Lance Williams) — texture downsampling pyramid untuk anti-aliasing
- **Spherical Coordinates** — untuk orbit camera
- **Cross Product & Surface Normal** — untuk normal dari gradient

