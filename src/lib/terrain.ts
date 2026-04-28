// ============================================================
//  terrain.ts  —  Orchestrator: menyatukan seluruh pipeline
// ------------------------------------------------------------
//  Alur per frame:
//    1. Update view matrix dari orbit camera
//    2. Update model matrix (kita diam di origin)
//    3. Hitung normal matrix
//    4. gl.clear, gl.useProgram, bind VAO, set uniform, gl.drawElements
//
//  TIDAK ADA library 3D — semua via API WebGL 2 mentah.
// ============================================================

import type { Mat4 } from './mat4';
import * as mat4 from './mat4';
import { createPlane, type PlaneGeometry } from './geometry';
import { OrbitCamera } from './orbit-camera';
import {
  VERTEX_SHADER, FRAGMENT_SHADER,
  LINE_VERTEX_SHADER, LINE_FRAGMENT_SHADER,
  SUN_VERTEX_SHADER, SUN_FRAGMENT_SHADER,
} from './shaders';
import {
  createProgram, getUniformLocations, getAttribLocations,
  createFloatBuffer, createIndexBuffer, setupAttrib,
  createTextureFromImage, loadImage,
} from './webgl-utils';

const PLANE_SIZE = 20;

// ============================================================
//  Adaptive performance tier
// ------------------------------------------------------------
//  Di mobile: turunkan resolusi mesh + pixel ratio + texture size
//             agar GPU HP tidak kewalahan.
//  Di desktop: tingkatkan parameter — GPU PC mampu handle lebih.
// ============================================================

export interface TerrainOptions {
  segments?: number;          // jumlah potongan plane per sumbu
  pixelRatioCap?: number;     // cap devicePixelRatio
  maxTextureSize?: number;    // cap untuk upload heightmap/albedo
}

const TIER_PRESETS: Record<'mobile' | 'desktop', Required<TerrainOptions>> = {
  // Mobile: 17K vertex, 1.5x DPR, texture max 1024 → aman di HP mid-range
  mobile:  { segments: 128, pixelRatioCap: 1.5, maxTextureSize: 1024 },
  // Desktop: 148K vertex, full Retina, texture 4K → hasil tajam
  desktop: { segments: 384, pixelRatioCap: 2,   maxTextureSize: 4096 },
};

/**
 * Deteksi tier device berdasarkan input method + viewport.
 * - Coarse pointer (touch-primary) + viewport kecil → mobile
 * - Selain itu → desktop (termasuk laptop touchscreen yang pakai mouse)
 */
function detectTier(): 'mobile' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  try {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const smallViewport = window.innerWidth < 900;
    return coarse && smallViewport ? 'mobile' : 'desktop';
  } catch {
    return 'desktop';
  }
}

// Base sunlight color (warm) & ambient (cool sky) — intensitas dikalikan uSunIntensity
const SUN_COLOR_BASE: [number, number, number] = [1.0, 0.95, 0.85];
const AMBIENT_BASE: [number, number, number]   = [0.25, 0.30, 0.38];
// Warna tanah default (tanpa texture warna) — coklat-abu natural
const DEFAULT_FALLBACK: [number, number, number] = [0.42, 0.40, 0.36];

/** Program utama (solid render dengan lighting + texture). */
const SOLID_UNIFORMS = [
  'uProjection', 'uView', 'uModel',
  'uDisplacementMap', 'uDisplacementScale', 'uDisplacementLod', 'uHasDisplacement',
  'uPlaneSizeXZ',
  'uAlbedoMap', 'uHasAlbedo', 'uFallbackColor',
  'uLightDir', 'uLightColor', 'uAmbientColor',
] as const;

const LINE_UNIFORMS = [
  'uProjection', 'uView', 'uModel',
  'uDisplacementMap', 'uDisplacementScale', 'uDisplacementLod', 'uHasDisplacement',
  'uLineColor',
] as const;

const SUN_UNIFORMS = ['uProjection', 'uView', 'uSize'] as const;

/** Jarak marker matahari dari origin (world units). Dipilih cukup jauh
 *  dari plane 20x20 agar tidak overlap dengan geometri terrain. */
const SUN_DISTANCE = 22;

const ATTRIBS = ['aPosition', 'aNormal', 'aUV'] as const;

export class TerrainScene {
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private container: HTMLElement;

  private solidProgram: WebGLProgram;
  private lineProgram: WebGLProgram;
  private sunProgram: WebGLProgram;
  private solidUniforms: Record<typeof SOLID_UNIFORMS[number], WebGLUniformLocation | null>;
  private lineUniforms: Record<typeof LINE_UNIFORMS[number], WebGLUniformLocation | null>;
  private sunUniforms: Record<typeof SUN_UNIFORMS[number], WebGLUniformLocation | null>;
  private solidAttribs: Record<typeof ATTRIBS[number], number>;
  private lineAttribs: Record<typeof ATTRIBS[number], number>;
  private sunAttribPos: number;
  private sunBuffer: WebGLBuffer;
  private sunVAO: WebGLVertexArrayObject;
  private sunPositionData = new Float32Array(3);

  private geometry: PlaneGeometry;
  private positionBuffer: WebGLBuffer;
  private normalBuffer: WebGLBuffer;
  private uvBuffer: WebGLBuffer;
  private triangleIndexBuffer: WebGLBuffer;
  private lineIndexBuffer: WebGLBuffer;

  /** VAO (Vertex Array Object) menyimpan konfigurasi attribute agar
   *  tidak perlu setup ulang tiap frame. WebGL 2 wajib support VAO. */
  private solidVAO: WebGLVertexArrayObject;
  private lineVAO: WebGLVertexArrayObject;

  private heightmapTexture: WebGLTexture | null = null;
  private albedoTexture: WebGLTexture | null = null;

  /** Copy pixel data heightmap di RAM untuk sampling di CPU
   *  (dipakai saat export OBJ — GPU texture tidak bisa di-read murah). */
  private heightmapImageData: ImageData | null = null;

  /** Matriks (re-used tiap frame agar tidak alokasi baru). */
  private projection: Mat4 = mat4.create();
  private view: Mat4 = mat4.create();
  private model: Mat4 = mat4.identity();

  private camera: OrbitCamera;
  private detachCamera: () => void;
  private resizeObserver: ResizeObserver;
  private rafId = 0;

  /** Performance config (tier-dependent). */
  private segments: number;
  private pixelRatioCap: number;
  private textureMaxSize: number;
  private tier: 'mobile' | 'desktop';

  /** State yang di-drive UI. */
  private displacementScale = 3.0;
  private displacementLod = 1.0;     // 0 = max detail (noisy), 5 = sangat halus
  private wireframeMode = false;
  private terrainWidth = PLANE_SIZE;
  private terrainLength = PLANE_SIZE;

  /** Lighting state — azimuth & elevation dalam derajat (lebih intuitif di UI). */
  private sunAzimuth = 45;    // horizontal angle, 0° = dari +Z, 90° = dari +X
  private sunElevation = 40;  // vertical angle, 0° = horizon, 90° = lurus atas
  private sunIntensity = 1.3;
  private ambientIntensity = 0.7;

  /** Reused vector untuk light direction tiap frame. */
  private lightDirCache = new Float32Array(3);
  private lightColorCache = new Float32Array(3);
  private ambientCache = new Float32Array(3);

  constructor(container: HTMLElement, options: TerrainOptions = {}) {
    this.container = container;

    // Deteksi tier + pilih preset, lalu override dengan options kalau ada
    this.tier = detectTier();
    const preset = TIER_PRESETS[this.tier];
    this.segments       = options.segments       ?? preset.segments;
    this.pixelRatioCap  = options.pixelRatioCap  ?? preset.pixelRatioCap;
    this.textureMaxSize = options.maxTextureSize ?? preset.maxTextureSize;

    // ---------- 1. Setup canvas + WebGL2 context ----------
    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    container.appendChild(this.canvas);

    const gl = this.canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      // Wajib true agar `canvas.toBlob()`/`toDataURL()` bisa baca drawing
      // buffer untuk fitur "Export Image". Tanpa ini, buffer dihapus
      // browser setelah compositing → hasil screenshot blank.
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('Browser Anda tidak mendukung WebGL 2. Coba Chrome/Firefox versi terbaru.');
    }
    this.gl = gl;

    gl.clearColor(0.043, 0.071, 0.125, 1.0);
    gl.enable(gl.DEPTH_TEST);
    // Backface culling dinonaktifkan agar terrain terlihat dari sisi
    // bawah juga (untuk inspeksi). Fragment shader memakai `gl_FrontFacing`
    // untuk membalik normal pada sisi belakang supaya lighting tetap benar.

    // ---------- 2. Compile shader program ----------
    this.solidProgram = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    this.lineProgram  = createProgram(gl, LINE_VERTEX_SHADER, LINE_FRAGMENT_SHADER);
    this.sunProgram   = createProgram(gl, SUN_VERTEX_SHADER, SUN_FRAGMENT_SHADER);

    this.solidUniforms = getUniformLocations(gl, this.solidProgram, SOLID_UNIFORMS);
    this.lineUniforms  = getUniformLocations(gl, this.lineProgram, LINE_UNIFORMS);
    this.sunUniforms   = getUniformLocations(gl, this.sunProgram, SUN_UNIFORMS);
    this.solidAttribs  = getAttribLocations(gl, this.solidProgram, ATTRIBS);
    this.lineAttribs   = getAttribLocations(gl, this.lineProgram, ATTRIBS);
    this.sunAttribPos  = gl.getAttribLocation(this.sunProgram, 'aPos');

    // ---------- 3. Generate geometri + upload ke GPU ----------
    this.geometry = createPlane(PLANE_SIZE, this.segments);

    this.positionBuffer      = createFloatBuffer(gl, this.geometry.positions);
    this.normalBuffer        = createFloatBuffer(gl, this.geometry.normals);
    this.uvBuffer            = createFloatBuffer(gl, this.geometry.uvs);
    this.triangleIndexBuffer = createIndexBuffer(gl, this.geometry.triangleIndices);
    this.lineIndexBuffer     = createIndexBuffer(gl, this.geometry.lineIndices);

    // ---------- 4. Setup VAO untuk solid render ----------
    this.solidVAO = this.createVAO(this.solidAttribs, this.triangleIndexBuffer);
    this.lineVAO  = this.createVAO(this.lineAttribs, this.lineIndexBuffer);

    // ---------- 4b. Setup buffer & VAO untuk marker matahari ----------
    // Hanya 1 vertex (posisi matahari) — di-update tiap frame via bufferSubData.
    this.sunBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sunBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.sunPositionData, gl.DYNAMIC_DRAW);

    this.sunVAO = gl.createVertexArray()!;
    gl.bindVertexArray(this.sunVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sunBuffer);
    gl.enableVertexAttribArray(this.sunAttribPos);
    gl.vertexAttribPointer(this.sunAttribPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // ---------- 5. Camera + resize observer ----------
    this.camera = new OrbitCamera({ distance: 28, yaw: Math.PI / 4, pitch: Math.PI / 5 });
    this.detachCamera = this.camera.attach(this.canvas);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    // ---------- 6. Start render loop ----------
    // Log kapabilitas GPU — berguna saat debug di mobile (pakai remote DevTools):
    //   - MAX_TEXTURE_SIZE < image asli → texture akan di-downscale otomatis
    //   - RENDERER string → tahu GPU apa (Adreno/Mali/PowerVR)
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugExt
      ? gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    console.log('[TerrainScene] init OK', {
      tier: this.tier,
      vertices: this.geometry.vertexCount,
      segments: this.segments,
      pixelRatioCap: this.pixelRatioCap,
      textureMaxSize: this.textureMaxSize,
      glVersion: gl.getParameter(gl.VERSION),
      renderer: rendererStr,
      gpuMaxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    });
    this.updateModelScale();
    this.loop();
  }

  /** Bikin VAO + hubungkan semua attribute ke buffer yang sesuai. */
  private createVAO(
    attribs: Record<string, number>,
    indexBuffer: WebGLBuffer,
  ): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('gl.createVertexArray returned null');

    gl.bindVertexArray(vao);
    setupAttrib(gl, attribs.aPosition, this.positionBuffer, 3);
    setupAttrib(gl, attribs.aNormal,   this.normalBuffer,   3);
    setupAttrib(gl, attribs.aUV,       this.uvBuffer,       2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bindVertexArray(null);
    return vao;
  }

  /** Re-hitung projection matrix + resize canvas drawing buffer. */
  private resize(): void {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio, this.pixelRatioCap);
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.canvas.width  = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    const aspect = this.canvas.width / this.canvas.height;
    const fovy = (50 * Math.PI) / 180;
    mat4.perspective(fovy, aspect, 0.1, 1000, this.projection);
  }

  /** requestAnimationFrame loop. */
  private loop = (): void => {
    this.rafId = requestAnimationFrame(this.loop);
    this.render();
  };

  private render(): void {
    const gl = this.gl;

    this.camera.getViewMatrix(this.view);

    // Konversi azimuth/elevation (derajat) → vektor arah matahari (world space).
    // azimuth: putar horizontal — 0° = matahari di arah +Z, searah jarum jam.
    // elevation: 0° = horizon, 90° = zenith (lurus atas).
    const az = (this.sunAzimuth * Math.PI) / 180;
    const el = (this.sunElevation * Math.PI) / 180;
    const cosEl = Math.cos(el);
    this.lightDirCache[0] = Math.sin(az) * cosEl;
    this.lightDirCache[1] = Math.sin(el);
    this.lightDirCache[2] = Math.cos(az) * cosEl;

    // Warna cahaya = warna dasar × intensitas
    this.lightColorCache[0] = SUN_COLOR_BASE[0] * this.sunIntensity;
    this.lightColorCache[1] = SUN_COLOR_BASE[1] * this.sunIntensity;
    this.lightColorCache[2] = SUN_COLOR_BASE[2] * this.sunIntensity;

    this.ambientCache[0] = AMBIENT_BASE[0] * this.ambientIntensity;
    this.ambientCache[1] = AMBIENT_BASE[1] * this.ambientIntensity;
    this.ambientCache[2] = AMBIENT_BASE[2] * this.ambientIntensity;

    this.updateModelScale();
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (this.wireframeMode) {
      this.drawWireframe();
    } else {
      this.drawSolid();
    }

    // Marker matahari digambar SETELAH terrain agar blending additif
    // tidak mewarnai permukaan yang di belakang.
    this.drawSun();
  }

  /**
   * Render marker matahari sebagai 1 titik GL_POINTS dengan glow additive.
   * Posisi = lightDir × SUN_DISTANCE (searah cahaya, di "langit").
   */
  private drawSun(): void {
    const gl = this.gl;

    this.sunPositionData[0] = this.lightDirCache[0] * SUN_DISTANCE;
    this.sunPositionData[1] = this.lightDirCache[1] * SUN_DISTANCE;
    this.sunPositionData[2] = this.lightDirCache[2] * SUN_DISTANCE;

    gl.bindBuffer(gl.ARRAY_BUFFER, this.sunBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sunPositionData);

    gl.useProgram(this.sunProgram);
    gl.bindVertexArray(this.sunVAO);

    gl.uniformMatrix4fv(this.sunUniforms.uProjection, false, this.projection);
    gl.uniformMatrix4fv(this.sunUniforms.uView,       false, this.view);
    // Ukuran dasar 1200 px pada jarak 1 → di-scale GPU dengan 1/dist.
    // Pada kamera default (dist ~22), size akhir ≈ 55 px = cukup terlihat.
    gl.uniform1f(this.sunUniforms.uSize, 1200);

    // Additive blending supaya glow tidak menggelapkan background
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);  // jangan tulis depth — matahari tidak oklusi apapun
    gl.drawArrays(gl.POINTS, 0, 1);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    gl.bindVertexArray(null);
  }

  private drawSolid(): void {
    const gl = this.gl;
    const u = this.solidUniforms;

    gl.useProgram(this.solidProgram);
    gl.bindVertexArray(this.solidVAO);

    gl.uniformMatrix4fv(u.uProjection, false, this.projection);
    gl.uniformMatrix4fv(u.uView,       false, this.view);
    gl.uniformMatrix4fv(u.uModel,      false, this.model);

    gl.uniform1f(u.uDisplacementScale, this.displacementScale);
    gl.uniform1f(u.uDisplacementLod,   this.displacementLod);
    gl.uniform2f(u.uPlaneSizeXZ,       this.terrainWidth, this.terrainLength);

    // Bind texture ke texture unit
    gl.activeTexture(gl.TEXTURE0);
    if (this.heightmapTexture) {
      gl.bindTexture(gl.TEXTURE_2D, this.heightmapTexture);
      gl.uniform1i(u.uDisplacementMap, 0);
      gl.uniform1i(u.uHasDisplacement, 1);
    } else {
      gl.uniform1i(u.uHasDisplacement, 0);
    }

    gl.activeTexture(gl.TEXTURE1);
    if (this.albedoTexture) {
      gl.bindTexture(gl.TEXTURE_2D, this.albedoTexture);
      gl.uniform1i(u.uAlbedoMap, 1);
      gl.uniform1i(u.uHasAlbedo, 1);
    } else {
      gl.uniform1i(u.uHasAlbedo, 0);
    }

    gl.uniform3fv(u.uFallbackColor, DEFAULT_FALLBACK);
    gl.uniform3fv(u.uLightDir,      this.lightDirCache);
    gl.uniform3fv(u.uLightColor,    this.lightColorCache);
    gl.uniform3fv(u.uAmbientColor,  this.ambientCache);

    gl.drawElements(
      gl.TRIANGLES,
      this.geometry.triangleIndices.length,
      gl.UNSIGNED_INT,
      0,
    );
    gl.bindVertexArray(null);
  }

  private drawWireframe(): void {
    const gl = this.gl;
    const u = this.lineUniforms;

    gl.useProgram(this.lineProgram);
    gl.bindVertexArray(this.lineVAO);

    gl.uniformMatrix4fv(u.uProjection, false, this.projection);
    gl.uniformMatrix4fv(u.uView,       false, this.view);
    gl.uniformMatrix4fv(u.uModel,      false, this.model);
    gl.uniform1f(u.uDisplacementScale, this.displacementScale);
    gl.uniform1f(u.uDisplacementLod,   this.displacementLod);

    gl.activeTexture(gl.TEXTURE0);
    if (this.heightmapTexture) {
      gl.bindTexture(gl.TEXTURE_2D, this.heightmapTexture);
      gl.uniform1i(u.uDisplacementMap, 0);
      gl.uniform1i(u.uHasDisplacement, 1);
    } else {
      gl.uniform1i(u.uHasDisplacement, 0);
    }

    gl.uniform3f(u.uLineColor, 0.55, 0.70, 0.95);

    gl.drawElements(
      gl.LINES,
      this.geometry.lineIndices.length,
      gl.UNSIGNED_INT,
      0,
    );
    gl.bindVertexArray(null);
  }

  // ============================================================
  //  Public API — dipanggil oleh UI
  // ============================================================

  async loadHeightmap(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      // Hapus texture lama dari VRAM sebelum ganti
      if (this.heightmapTexture) this.gl.deleteTexture(this.heightmapTexture);
      this.heightmapTexture = createTextureFromImage(this.gl, img, 'displacement', this.textureMaxSize);
      // Simpan copy ImageData (downsampled) untuk CPU access saat export OBJ.
      // Tanpa ini, export harus `gl.readPixels` dari texture — lebih mahal.
      this.heightmapImageData = imageToImageData(img, 1024);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async loadColorTexture(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      if (this.albedoTexture) this.gl.deleteTexture(this.albedoTexture);
      this.albedoTexture = createTextureFromImage(this.gl, img, 'albedo', this.textureMaxSize);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  clearHeightmap(): void {
    if (this.heightmapTexture) {
      this.gl.deleteTexture(this.heightmapTexture);
      this.heightmapTexture = null;
    }
    this.heightmapImageData = null;
  }

  /**
   * Export terrain ke string format Wavefront .obj.
   *
   * Pipeline:
   *   1. Iterasi semua vertex plane, sample heightmap di CPU via ImageData
   *   2. Apply displacement ke posisi Y vertex
   *   3. Hitung normal dari gradient heightmap (mirror logika fragment shader)
   *   4. Format sebagai text .obj (v, vt, vn, f)
   *
   * Format .obj dipilih karena paling universal — Blender, Unity, Unreal,
   * 3ds Max, Sketchfab, Microsoft 3D Viewer, viewer web, semuanya baca.
   */
  exportOBJ(): string {
    const { positions, uvs, triangleIndices, vertexCount } = this.geometry;
    const scale = this.displacementScale;
    const img = this.heightmapImageData;
    const hasDisp = !!img;

    // Sample heightmap di UV space (0..1). Clamp ke edge.
    const sample = (u: number, v: number): number => {
      if (!img) return 0;
      const uu = u < 0 ? 0 : u > 1 ? 1 : u;
      const vv = v < 0 ? 0 : v > 1 ? 1 : v;
      const x = Math.min(img.width - 1, Math.floor(uu * img.width));
      const y = Math.min(img.height - 1, Math.floor(vv * img.height));
      return img.data[(y * img.width + x) * 4] / 255;
    };

    const tU = img ? 1 / img.width  : 0;
    const tV = img ? 1 / img.height : 0;

    const displacedPos = new Float32Array(positions.length);
    const displacedNrm = new Float32Array(positions.length);

    for (let i = 0; i < vertexCount; i++) {
      const u = uvs[i * 2];
      const v = uvs[i * 2 + 1];

      const h = hasDisp ? sample(u, v) : 0;
      displacedPos[i * 3]     = positions[i * 3] * (this.terrainWidth / PLANE_SIZE);
      displacedPos[i * 3 + 1] = positions[i * 3 + 1] + h * scale;
      displacedPos[i * 3 + 2] = positions[i * 3 + 2] * (this.terrainLength / PLANE_SIZE);

      if (hasDisp) {
        const hL = sample(u - tU, v);
        const hR = sample(u + tU, v);
        const hD = sample(u, v - tV);
        const hUp = sample(u, v + tV);
        const dhdx = ((hR - hL) * 0.5 / tU) * scale / this.terrainWidth;
        const dhdz = ((hUp - hD) * 0.5 / tV) * scale / this.terrainLength;
        const nx = -dhdx, ny = 1, nz = -dhdz;
        const len = Math.hypot(nx, ny, nz);
        displacedNrm[i * 3]     = nx / len;
        displacedNrm[i * 3 + 1] = ny / len;
        displacedNrm[i * 3 + 2] = nz / len;
      } else {
        displacedNrm[i * 3 + 1] = 1;
      }
    }

    // ---- Bake lighting ke vertex color ----
    // Banyak viewer .obj (Exhibit, 3dviewer.net, MeshLab, Blender) support
    // extension non-standar `v x y z r g b` — vertex color per-titik.
    // Kita pre-compute Lambertian diffuse + ambient dengan setting matahari
    // user, lalu tulis sebagai warna vertex. Hasil: viewer kasih "flood light"
    // pun permukaan tetap tampak ber-shading sesuai arah matahari kita.
    const az = (this.sunAzimuth   * Math.PI) / 180;
    const el = (this.sunElevation * Math.PI) / 180;
    const cosEl = Math.cos(el);
    const lx = Math.sin(az) * cosEl;
    const ly = Math.sin(el);
    const lz = Math.cos(az) * cosEl;

    const ambR = AMBIENT_BASE[0] * this.ambientIntensity;
    const ambG = AMBIENT_BASE[1] * this.ambientIntensity;
    const ambB = AMBIENT_BASE[2] * this.ambientIntensity;
    const sunR = SUN_COLOR_BASE[0] * this.sunIntensity;
    const sunG = SUN_COLOR_BASE[1] * this.sunIntensity;
    const sunB = SUN_COLOR_BASE[2] * this.sunIntensity;
    const baseR = DEFAULT_FALLBACK[0];
    const baseG = DEFAULT_FALLBACK[1];
    const baseB = DEFAULT_FALLBACK[2];

    // Gamma encode supaya warna terlihat sama seperti di web (sRGB).
    const encode = (c: number) => {
      const v = c < 0 ? 0 : c > 1 ? 1 : c;
      return Math.pow(v, 1 / 2.2);
    };

    const lines: string[] = [
      '# Terrain export — Raw WebGL 2 Terrain Generator',
      `# Vertices: ${vertexCount}, Triangles: ${triangleIndices.length / 3}`,
      `# Plane ${this.terrainWidth}x${this.terrainLength}, Segments ${this.segments}x${this.segments}`,
      `# Displacement scale: ${scale}`,
      `# Sun baked: azimuth=${this.sunAzimuth}° elevation=${this.sunElevation}° intensity=${this.sunIntensity}`,
      '# Vertex format: v x y z r g b (warna di-bake, viewer compatible: Blender, MeshLab, 3dviewer.net)',
      '',
      'o Terrain',
      '',
    ];

    for (let i = 0; i < vertexCount; i++) {
      const nx = displacedNrm[i * 3];
      const ny = displacedNrm[i * 3 + 1];
      const nz = displacedNrm[i * 3 + 2];
      const NdotL = Math.max(0, nx * lx + ny * ly + nz * lz);

      const r = encode(baseR * (ambR + sunR * NdotL));
      const g = encode(baseG * (ambG + sunG * NdotL));
      const b = encode(baseB * (ambB + sunB * NdotL));

      lines.push(
        `v ${displacedPos[i*3].toFixed(4)} ${displacedPos[i*3+1].toFixed(4)} ${displacedPos[i*3+2].toFixed(4)} ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`,
      );
    }
    lines.push('');
    for (let i = 0; i < vertexCount; i++) {
      // Konvensi UV di OBJ: v=0 bottom, v=1 top (seperti OpenGL standar,
      // TANPA flipY). Sedangkan di web kita pakai flipY=true + v=1-row/segs,
      // yang artinya UV v=0 di geometry kita = north = atas peta.
      //
      // Untuk viewer/Blender yang load texture di atas OBJ ini tanpa flip,
      // kita tulis `1 - v` supaya north peta tetap muncul di sisi utara
      // terrain. Tanpa flip, texture terlihat MIRROR N-S.
      const u = uvs[i * 2];
      const v = 1 - uvs[i * 2 + 1];
      lines.push(`vt ${u.toFixed(4)} ${v.toFixed(4)}`);
    }
    lines.push('');
    for (let i = 0; i < vertexCount; i++) {
      lines.push(`vn ${displacedNrm[i*3].toFixed(4)} ${displacedNrm[i*3+1].toFixed(4)} ${displacedNrm[i*3+2].toFixed(4)}`);
    }
    lines.push('', 's 1'); // smooth shading on
    // Face: format v/vt/vn, index 1-based
    for (let i = 0; i < triangleIndices.length; i += 3) {
      const a = triangleIndices[i]     + 1;
      const b = triangleIndices[i + 1] + 1;
      const c = triangleIndices[i + 2] + 1;
      lines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
    }

    return lines.join('\n');
  }

  /** Trigger download file .obj di browser. */
  downloadOBJ(filename = 'terrain.obj'): void {
    const data = this.exportOBJ();
    const blob = new Blob([data], { type: 'model/obj' });
    this.triggerDownload(blob, filename);
  }

  /**
   * Snapshot canvas saat ini ke file .png.
   * Require `preserveDrawingBuffer: true` saat init context (sudah di-set).
   */
  downloadPNG(filename = 'terrain.png'): void {
    // Force render dulu agar buffer berisi frame terbaru (kalau user baru saja
    // adjust slider dan belum sempat rAF berikutnya).
    this.render();
    this.canvas.toBlob((blob) => {
      if (!blob) {
        console.error('[downloadPNG] canvas.toBlob returned null');
        return;
      }
      this.triggerDownload(blob, filename);
    }, 'image/png');
  }

  private triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  clearColorTexture(): void {
    if (this.albedoTexture) {
      this.gl.deleteTexture(this.albedoTexture);
      this.albedoTexture = null;
    }
  }

  setDisplacementScale(value: number): void {
    this.displacementScale = value;
  }

  setTerrainWidth(value: number): void {
    this.terrainWidth = Math.max(1, value);
    this.updateModelScale();
  }

  setTerrainLength(value: number): void {
    this.terrainLength = Math.max(1, value);
    this.updateModelScale();
  }

  /** LOD mipmap untuk displacement. 0 = detail maksimum (bisa noisy),
   *  semakin besar → semakin halus (low-pass filter oleh mipmap GPU). */
  setSmoothness(lod: number): void {
    this.displacementLod = Math.max(0, lod);
  }

  setSunAzimuth(degrees: number): void { this.sunAzimuth = degrees; }
  setSunElevation(degrees: number): void { this.sunElevation = degrees; }
  setSunIntensity(value: number): void { this.sunIntensity = value; }
  setAmbientIntensity(value: number): void { this.ambientIntensity = value; }

  setWireframe(enabled: boolean): void {
    this.wireframeMode = enabled;
  }

  private updateModelScale(): void {
    mat4.identity(this.model);
    this.model[0] = this.terrainWidth / PLANE_SIZE;
    this.model[10] = this.terrainLength / PLANE_SIZE;
  }

  dispose(): void {
    const gl = this.gl;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.detachCamera();

    gl.deleteBuffer(this.positionBuffer);
    gl.deleteBuffer(this.normalBuffer);
    gl.deleteBuffer(this.uvBuffer);
    gl.deleteBuffer(this.triangleIndexBuffer);
    gl.deleteBuffer(this.lineIndexBuffer);
    gl.deleteBuffer(this.sunBuffer);
    gl.deleteVertexArray(this.solidVAO);
    gl.deleteVertexArray(this.lineVAO);
    gl.deleteVertexArray(this.sunVAO);
    gl.deleteProgram(this.solidProgram);
    gl.deleteProgram(this.lineProgram);
    gl.deleteProgram(this.sunProgram);
    if (this.heightmapTexture) gl.deleteTexture(this.heightmapTexture);
    if (this.albedoTexture)    gl.deleteTexture(this.albedoTexture);

    this.canvas.remove();
  }
}

/**
 * Render HTMLImage ke offscreen 2D canvas → ambil raw pixel data.
 * Image besar (mis. 5554×5209) di-downsample supaya tidak makan RAM berlebih.
 * Untuk plane 256x256, resolusi 1024 sudah cukup untuk sampling height & gradient.
 */
function imageToImageData(img: HTMLImageElement, maxSize: number): ImageData {
  const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
  const w = Math.max(1, Math.floor(img.width * scale));
  const h = Math.max(1, Math.floor(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung 2D canvas context');
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}
