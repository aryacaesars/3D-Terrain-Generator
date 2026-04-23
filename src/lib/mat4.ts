// ============================================================
//  mat4.ts  —  Library matriks 4x4 manual (tulis sendiri, no gl-matrix)
// ------------------------------------------------------------
//  Matriks disimpan sebagai Float32Array panjang 16 dengan
//  ORDER COLUMN-MAJOR (sesuai konvensi OpenGL/WebGL).
//
//      Indeks di array   →   Posisi matematis (row, col)
//      [ 0  4  8 12 ]        [ m00 m01 m02 m03 ]
//      [ 1  5  9 13 ]   =    [ m10 m11 m12 m13 ]
//      [ 2  6 10 14 ]        [ m20 m21 m22 m23 ]
//      [ 3  7 11 15 ]        [ m30 m31 m32 m33 ]
//
//  Artinya baris pertama [1,0,0,0] disimpan sebagai
//  out[0]=1, out[4]=0, out[8]=0, out[12]=0.
// ============================================================

export type Mat4 = Float32Array;
export type Vec3 = [number, number, number] | readonly [number, number, number];

export function create(): Mat4 {
  return new Float32Array(16);
}

/** Matriks identitas. */
export function identity(out: Mat4 = create()): Mat4 {
  out[0] = 1;  out[1] = 0;  out[2] = 0;  out[3] = 0;
  out[4] = 0;  out[5] = 1;  out[6] = 0;  out[7] = 0;
  out[8] = 0;  out[9] = 0;  out[10] = 1; out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}

/**
 * Perkalian matriks: out = a * b
 * Urutan PENTING — ini non-komutatif.
 * Kalau mau transform "translate lalu rotate", tulis multiply(R, T).
 */
export function multiply(a: Mat4, b: Mat4, out: Mat4 = create()): Mat4 {
  const a00 = a[0],  a01 = a[1],  a02 = a[2],  a03 = a[3];
  const a10 = a[4],  a11 = a[5],  a12 = a[6],  a13 = a[7];
  const a20 = a[8],  a21 = a[9],  a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  let b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
  out[0]  = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[1]  = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[2]  = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[3]  = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[4]; b1 = b[5]; b2 = b[6]; b3 = b[7];
  out[4]  = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[5]  = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[6]  = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[7]  = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[8]; b1 = b[9]; b2 = b[10]; b3 = b[11];
  out[8]  = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[9]  = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
  out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  return out;
}

/**
 * Matriks proyeksi perspektif.
 *
 * Membangun frustum: ruang 3D yang akan di-"pipihkan" ke layar.
 * Vertex dengan Z lebih jauh → muncul lebih kecil (karena pembagian
 * perspektif oleh komponen w di pipeline WebGL).
 *
 * @param fovy  field of view vertikal dalam RADIAN (mis. 50° = 50*π/180)
 * @param aspect  w/h layar
 * @param near  jarak plane dekat (> 0)
 * @param far   jarak plane jauh
 */
export function perspective(
  fovy: number,
  aspect: number,
  near: number,
  far: number,
  out: Mat4 = create(),
): Mat4 {
  const f = 1.0 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);

  out[0] = f / aspect;
  out[1] = 0; out[2] = 0; out[3] = 0;

  out[4] = 0;
  out[5] = f;
  out[6] = 0; out[7] = 0;

  out[8] = 0; out[9] = 0;
  out[10] = (far + near) * nf;
  out[11] = -1;

  out[12] = 0; out[13] = 0;
  out[14] = 2 * far * near * nf;
  out[15] = 0;

  return out;
}

/**
 * Matriks view — menempatkan kamera di `eye` yang melihat ke `target`.
 *
 * Prinsipnya: membuat basis ortonormal {right, up, forward} dari
 * posisi kamera, lalu mentransformasi dunia agar kamera ada di origin
 * menghadap -Z.
 */
export function lookAt(
  eye: Vec3, target: Vec3, up: Vec3,
  out: Mat4 = create(),
): Mat4 {
  // forward = normalize(eye - target)   (kamera menghadap -forward)
  let fx = eye[0] - target[0];
  let fy = eye[1] - target[1];
  let fz = eye[2] - target[2];
  let rlf = 1 / Math.hypot(fx, fy, fz);
  fx *= rlf; fy *= rlf; fz *= rlf;

  // right = normalize(cross(up, forward))
  let rx = up[1] * fz - up[2] * fy;
  let ry = up[2] * fx - up[0] * fz;
  let rz = up[0] * fy - up[1] * fx;
  const rlr = 1 / Math.hypot(rx, ry, rz);
  rx *= rlr; ry *= rlr; rz *= rlr;

  // upNew = cross(forward, right)  (sudah ortonormal)
  const ux = fy * rz - fz * ry;
  const uy = fz * rx - fx * rz;
  const uz = fx * ry - fy * rx;

  out[0] = rx; out[1] = ux; out[2] = fx;  out[3] = 0;
  out[4] = ry; out[5] = uy; out[6] = fy;  out[7] = 0;
  out[8] = rz; out[9] = uz; out[10] = fz; out[11] = 0;
  out[12] = -(rx * eye[0] + ry * eye[1] + rz * eye[2]);
  out[13] = -(ux * eye[0] + uy * eye[1] + uz * eye[2]);
  out[14] = -(fx * eye[0] + fy * eye[1] + fz * eye[2]);
  out[15] = 1;

  return out;
}

/** Translasi: geser posisi sebesar (x, y, z). */
export function translation(x: number, y: number, z: number, out: Mat4 = create()): Mat4 {
  identity(out);
  out[12] = x; out[13] = y; out[14] = z;
  return out;
}

/** Rotasi terhadap sumbu X sebesar `rad` radian. */
export function rotationX(rad: number, out: Mat4 = create()): Mat4 {
  const c = Math.cos(rad), s = Math.sin(rad);
  out[0] = 1; out[1] = 0; out[2] = 0;  out[3] = 0;
  out[4] = 0; out[5] = c; out[6] = s;  out[7] = 0;
  out[8] = 0; out[9] = -s; out[10] = c; out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}

/** Rotasi terhadap sumbu Y sebesar `rad` radian. */
export function rotationY(rad: number, out: Mat4 = create()): Mat4 {
  const c = Math.cos(rad), s = Math.sin(rad);
  out[0] = c; out[1] = 0; out[2] = -s; out[3] = 0;
  out[4] = 0; out[5] = 1; out[6] = 0;  out[7] = 0;
  out[8] = s; out[9] = 0; out[10] = c; out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}

/**
 * Invers matriks 4x4 (Cramer's rule).
 * Dipakai untuk menghitung view dari camera matrix atau normal matrix.
 * Return null kalau matriks singular (determinant = 0).
 */
export function invert(m: Mat4, out: Mat4 = create()): Mat4 | null {
  const a00 = m[0],  a01 = m[1],  a02 = m[2],  a03 = m[3];
  const a10 = m[4],  a11 = m[5],  a12 = m[6],  a13 = m[7];
  const a20 = m[8],  a21 = m[9],  a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  det = 1.0 / det;

  out[0]  = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1]  = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2]  = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3]  = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4]  = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5]  = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6]  = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7]  = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8]  = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9]  = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;

  return out;
}

/** Transpose matriks (tukar baris dengan kolom). */
export function transpose(m: Mat4, out: Mat4 = create()): Mat4 {
  if (out === m) {
    const a01 = m[1], a02 = m[2], a03 = m[3];
    const a12 = m[6], a13 = m[7];
    const a23 = m[11];
    out[1] = m[4];  out[2] = m[8];  out[3] = m[12];
    out[4] = a01;   out[6] = m[9];  out[7] = m[13];
    out[8] = a02;   out[9] = a12;   out[11] = m[14];
    out[12] = a03;  out[13] = a13;  out[14] = a23;
  } else {
    out[0] = m[0];  out[1] = m[4];  out[2] = m[8];   out[3] = m[12];
    out[4] = m[1];  out[5] = m[5];  out[6] = m[9];   out[7] = m[13];
    out[8] = m[2];  out[9] = m[6];  out[10] = m[10]; out[11] = m[14];
    out[12] = m[3]; out[13] = m[7]; out[14] = m[11]; out[15] = m[15];
  }
  return out;
}

/**
 * Normal matrix = transpose(inverse(upper-left 3x3 of model)).
 * Dipakai di vertex shader untuk mentransformasi normal dengan benar
 * saat model matrix mengandung non-uniform scale. Kita simpan sebagai
 * 4x4 (row/col ke-4 di-zero out) agar pas dengan signature uniform mat4.
 */
export function normalMatrix(model: Mat4, out: Mat4 = create()): Mat4 {
  const inv = invert(model, create());
  if (!inv) return identity(out);
  return transpose(inv, out);
}
