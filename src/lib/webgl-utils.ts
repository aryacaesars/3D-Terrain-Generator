// ============================================================
//  webgl-utils.ts  —  Helper low-level untuk WebGL 2
// ------------------------------------------------------------
//  Fungsi kecil yang merapikan pemanggilan API WebGL mentah:
//  compile shader, link program, upload buffer, upload texture.
//  Ini BUKAN library 3D — hanya boilerplate untuk menghindari
//  mengulang 10 baris `gl.createBuffer(); gl.bindBuffer(...)` dll.
// ============================================================

/** Kompilasi satu shader (vertex atau fragment) dari source GLSL. */
export function compileShader(
  gl: WebGL2RenderingContext,
  type: GLenum,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('gl.createShader returned null');

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? '(no info)';
    gl.deleteShader(shader);
    const kind = type === gl.VERTEX_SHADER ? 'VERTEX' : 'FRAGMENT';
    throw new Error(`[${kind} SHADER COMPILE ERROR]\n${info}\n\n--- source ---\n${source}`);
  }
  return shader;
}

/** Link vertex shader + fragment shader menjadi satu program yang bisa dipakai draw. */
export function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);

  const program = gl.createProgram();
  if (!program) throw new Error('gl.createProgram returned null');

  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) ?? '(no info)';
    gl.deleteProgram(program);
    throw new Error(`[PROGRAM LINK ERROR]\n${info}`);
  }

  // Shader object sudah terikat ke program; boleh dihapus agar GC.
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  return program;
}

/**
 * Cache lookup lokasi uniform/attribute.
 * Dipanggil sekali saat init agar tidak tiap frame `gl.getUniformLocation`.
 */
export function getUniformLocations<K extends string>(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  names: readonly K[],
): Record<K, WebGLUniformLocation | null> {
  const out = {} as Record<K, WebGLUniformLocation | null>;
  for (const name of names) {
    out[name] = gl.getUniformLocation(program, name);
  }
  return out;
}

export function getAttribLocations<K extends string>(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  names: readonly K[],
): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const name of names) {
    out[name] = gl.getAttribLocation(program, name);
  }
  return out;
}

/** Upload data ke GPU sebagai vertex buffer (ARRAY_BUFFER). */
export function createFloatBuffer(
  gl: WebGL2RenderingContext,
  data: Float32Array,
): WebGLBuffer {
  const buf = gl.createBuffer();
  if (!buf) throw new Error('gl.createBuffer returned null');
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return buf;
}

/** Upload data ke GPU sebagai index buffer (ELEMENT_ARRAY_BUFFER). */
export function createIndexBuffer(
  gl: WebGL2RenderingContext,
  data: Uint32Array,
): WebGLBuffer {
  const buf = gl.createBuffer();
  if (!buf) throw new Error('gl.createBuffer returned null');
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return buf;
}

/**
 * Hubungkan attribute shader dengan buffer yang sudah di-bind.
 * Harus dipanggil SAAT VAO aktif agar konfigurasi tersimpan di VAO.
 */
export function setupAttrib(
  gl: WebGL2RenderingContext,
  location: number,
  buffer: WebGLBuffer,
  size: number, // jumlah float per vertex (3 untuk pos/normal, 2 untuk UV)
): void {
  if (location < 0) return; // attribute tidak dipakai di shader → skip
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
}

export interface TextureOptions {
  /** Apakah texture perlu di-flip Y saat di-upload (untuk gambar HTML). */
  flipY?: boolean;
  /** Internal format — gunakan SRGB8_ALPHA8 untuk albedo warna. */
  internalFormat?: GLenum;
  format?: GLenum;
  type?: GLenum;
  /** Apakah men-generate mipmap (default true). */
  generateMipmap?: boolean;
}

/**
 * Cap ukuran texture. Mobile GPU sering punya MAX_TEXTURE_SIZE = 2048
 * atau 4096, dan `generateMipmap()` bisa silent-fail pada texture sangat
 * besar non-POT di driver mobile. Resolusi 2048 sudah jauh melebihi
 * kebutuhan plane 256 segmen (1 texel / 8 vertex) — downscale di atas
 * ini tidak terlihat hilang detail.
 */
const MAX_UPLOAD_SIZE = 2048;

/** Downscale HTMLImage ke canvas jika lebih besar dari `maxSize`. */
function prepareSource(
  image: HTMLImageElement,
  maxSize: number,
): { source: TexImageSource; width: number; height: number; wasResized: boolean } {
  const longest = Math.max(image.width, image.height);
  if (longest <= maxSize) {
    return { source: image, width: image.width, height: image.height, wasResized: false };
  }
  const scale = maxSize / longest;
  const width  = Math.max(1, Math.floor(image.width  * scale));
  const height = Math.max(1, Math.floor(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung 2D canvas context');
  ctx.drawImage(image, 0, 0, width, height);
  return { source: canvas, width, height, wasResized: true };
}

/**
 * Upload HTMLImageElement ke GPU sebagai texture 2D.
 * @param kind    'displacement' → data linear (grayscale heightmap)
 *                'albedo'       → data sRGB (foto/warna)
 * @param maxSize Override batas ukuran texture (default 2048).
 *                Gunakan nilai lebih kecil untuk mobile (~1024), lebih
 *                besar untuk desktop (~4096).
 */
export function createTextureFromImage(
  gl: WebGL2RenderingContext,
  image: HTMLImageElement,
  kind: 'displacement' | 'albedo',
  maxSize: number = MAX_UPLOAD_SIZE,
): WebGLTexture {
  // Capping: hormati batas GPU sekaligus batas yang diminta caller
  const gpuMax = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const limit = Math.min(maxSize, gpuMax);
  const { source, width, height, wasResized } = prepareSource(image, limit);

  if (wasResized) {
    console.log(
      `[texture:${kind}] downscale ${image.width}x${image.height} → ${width}x${height}`,
    );
  }

  const tex = gl.createTexture();
  if (!tex) throw new Error('gl.createTexture returned null');

  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

  if (kind === 'albedo') {
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8,
      width, height, 0,
      gl.RGBA, gl.UNSIGNED_BYTE, source,
    );
  } else {
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.RGBA,
      width, height, 0,
      gl.RGBA, gl.UNSIGNED_BYTE, source,
    );
  }

  // Cek error setelah upload — kalau ada, log biar bisa di-trace di mobile DevTools
  const uploadErr = gl.getError();
  if (uploadErr !== gl.NO_ERROR) {
    console.warn(`[texture:${kind}] texImage2D error 0x${uploadErr.toString(16)}`);
  }

  gl.generateMipmap(gl.TEXTURE_2D);
  const mipErr = gl.getError();
  if (mipErr !== gl.NO_ERROR) {
    console.warn(`[texture:${kind}] generateMipmap error 0x${mipErr.toString(16)}`);
  }

  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  return tex;
}

/** Load HTMLImageElement dari URL — Promise-based. */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Gagal load image: ${url}`));
    img.src = url;
  });
}
