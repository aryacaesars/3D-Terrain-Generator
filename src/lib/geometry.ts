// ============================================================
//  geometry.ts  —  Generator geometri plane grid MANUAL
// ------------------------------------------------------------
//  Di sinilah kita menunjukkan kepada dosen bagaimana "kotak"
//  dibentuk dari kumpulan segitiga, dan bagaimana tiap vertex
//  diberi koordinat, normal, dan UV.
//
//  Tidak ada library — semua hasil loop dan aritmatika tangan.
// ============================================================

export interface PlaneGeometry {
  /** Posisi vertex: [x0,y0,z0, x1,y1,z1, ...] panjang = vertexCount*3 */
  positions: Float32Array;
  /** Normal vertex: [nx0,ny0,nz0, ...] panjang = vertexCount*3 */
  normals: Float32Array;
  /** UV vertex: [u0,v0, u1,v1, ...] panjang = vertexCount*2 */
  uvs: Float32Array;
  /** Index untuk gl.TRIANGLES (3 index per segitiga). */
  triangleIndices: Uint32Array;
  /** Index untuk gl.LINES (wireframe, 2 index per garis). */
  lineIndices: Uint32Array;
  /** Jumlah vertex = (segments+1) * (segments+1) */
  vertexCount: number;
}

/**
 * Membuat bidang (plane) di bidang XZ, berada di y=0, menghadap +Y.
 *
 * Parameter:
 *   size      → panjang sisi plane dalam satuan dunia (mis. 20)
 *   segments  → jumlah potongan per sumbu. vertex = (segments+1)^2
 *
 * KENAPA manual? Untuk presentasi:
 *   - Dosen bisa melihat loop nested yang meng-generate vertex.
 *   - Rumus UV dan normal langsung terlihat di kode.
 *   - Tidak ada black-box seperti `new PlaneGeometry()`.
 *
 * Struktur indexing vertex:
 *   Grid (segments+1) x (segments+1) titik, index linear = row * (segments+1) + col
 *
 *   Contoh segments=2 (3x3 grid vertex, 2x2 grid quad):
 *
 *     6---7---8      z = +size/2
 *     |\  |\  |
 *     | \ | \ |
 *     3---4---5      z =  0
 *     |\  |\  |
 *     | \ | \ |
 *     0---1---2      z = -size/2
 *
 *     x = -size/2   0   +size/2
 *
 *   Setiap quad (mis. 0-1-4-3) dipecah jadi 2 segitiga:
 *     triangle A: 0, 1, 4
 *     triangle B: 0, 4, 3
 *   Urutan CCW (counter-clockwise) saat dilihat dari +Y,
 *   agar front-face pointing ke atas (normal +Y) → konsisten
 *   dengan backface culling default WebGL.
 */
export function createPlane(size: number, segments: number): PlaneGeometry {
  const verticesPerSide = segments + 1;
  const vertexCount = verticesPerSide * verticesPerSide;

  const positions = new Float32Array(vertexCount * 3);
  const normals   = new Float32Array(vertexCount * 3);
  const uvs       = new Float32Array(vertexCount * 2);

  const halfSize = size / 2;
  const step = size / segments;

  // ---------- Generate vertex ----------
  // Loop per row (z), per col (x). Urutan: row bawah → atas, col kiri → kanan.
  let pi = 0; // pointer ke positions
  let ni = 0; // pointer ke normals
  let ui = 0; // pointer ke uvs

  for (let row = 0; row < verticesPerSide; row++) {
    const z = -halfSize + row * step;
    // v (vertical UV): di-INVERSE agar orientasi match gambar HTML.
    //
    // Konteks: texture di-upload dengan UNPACK_FLIP_Y_WEBGL=true (standar,
    // agar albedo tidak tampak terbalik). Dengan flag itu, shader UV V=0
    // = BARIS ATAS gambar (umumnya utara di peta/citra satelit).
    //
    // Kalau kita pakai v = row/segments, UV V=0 jatuh di row=0 (z=-half),
    // sementara compass kita menganggap +Z sebagai utara. Hasilnya:
    // "utara gambar" muncul di "selatan plane" → rendering MIRROR N-S.
    //
    // Solusi: v = 1 - row/segments. Sekarang UV V=0 ada di row=max (z=+half)
    // = utara plane, match dengan utara gambar.
    const v = 1 - row / segments;

    for (let col = 0; col < verticesPerSide; col++) {
      const x = -halfSize + col * step;
      const u = col / segments;

      positions[pi++] = x;
      positions[pi++] = 0;  // plane datar, y=0 sebelum displacement
      positions[pi++] = z;

      // Semua normal awalnya menghadap ke +Y (karena plane horizontal).
      // Displacement akan tetap menggunakan normal ini sebagai arah
      // pergeseran vertex — jadi gunung terangkat ke atas.
      normals[ni++] = 0;
      normals[ni++] = 1;
      normals[ni++] = 0;

      uvs[ui++] = u;
      uvs[ui++] = v;
    }
  }

  // ---------- Generate index segitiga ----------
  // Tiap quad = 2 segitiga. Total segitiga = segments^2 * 2.
  // Index per triangle = 3, jadi total index = segments^2 * 6.
  const triangleIndices = new Uint32Array(segments * segments * 6);
  let ti = 0;

  for (let row = 0; row < segments; row++) {
    for (let col = 0; col < segments; col++) {
      // 4 corner vertex dari quad ini:
      //    tl ─── tr
      //    │      │
      //    bl ─── br
      const bl = row * verticesPerSide + col;
      const br = bl + 1;
      const tl = bl + verticesPerSide;
      const tr = tl + 1;

      // Winding CCW dilihat dari +Y (supaya front face = permukaan atas).
      // Verifikasi: cross((tr-bl), (br-bl)) = (0, step², 0) → normal +Y ✓
      //
      // Segitiga A: bl → tr → br
      triangleIndices[ti++] = bl;
      triangleIndices[ti++] = tr;
      triangleIndices[ti++] = br;
      // Segitiga B: bl → tl → tr
      triangleIndices[ti++] = bl;
      triangleIndices[ti++] = tl;
      triangleIndices[ti++] = tr;
    }
  }

  // ---------- Generate index garis (wireframe) ----------
  // Untuk menghindari menggambar edge dua kali (karena dua segitiga
  // tetangga berbagi edge), kita gambar HANYA:
  //   • semua edge horizontal (row) → (segments+1) baris × segments edge
  //   • semua edge vertikal (col)   → (segments+1) kolom × segments edge
  // Total edge = 2 * (segments+1) * segments
  // Total index = 2 * edge
  const lineEdgeCount = 2 * verticesPerSide * segments;
  const lineIndices = new Uint32Array(lineEdgeCount * 2);
  let li = 0;

  // Horizontal edges (menyambung col dan col+1 di row yang sama)
  for (let row = 0; row < verticesPerSide; row++) {
    for (let col = 0; col < segments; col++) {
      const a = row * verticesPerSide + col;
      const b = a + 1;
      lineIndices[li++] = a;
      lineIndices[li++] = b;
    }
  }
  // Vertical edges (menyambung row dan row+1 di col yang sama)
  for (let col = 0; col < verticesPerSide; col++) {
    for (let row = 0; row < segments; row++) {
      const a = row * verticesPerSide + col;
      const b = a + verticesPerSide;
      lineIndices[li++] = a;
      lineIndices[li++] = b;
    }
  }

  return { positions, normals, uvs, triangleIndices, lineIndices, vertexCount };
}
