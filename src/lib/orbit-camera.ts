// ============================================================
//  orbit-camera.ts  —  Orbit camera MANUAL dari event mouse
// ------------------------------------------------------------
//  Posisi kamera dinyatakan dalam KOORDINAT SPHERICAL
//  (distance, yaw, pitch) terhadap satu titik `target`.
//
//  Kontrol:
//    • Left-drag   → rotate (ubah yaw & pitch)
//    • Right-drag  → pan (geser target di bidang kamera)
//    • Scroll      → zoom (ubah distance)
// ============================================================

import type { Mat4, Vec3 } from './mat4';
import * as mat4 from './mat4';

type DragMode = 'none' | 'rotate' | 'pan';

export class OrbitCamera {
  private distance: number;
  private yaw: number;
  private pitch: number;
  private target: [number, number, number];

  private mode: DragMode = 'none';
  private lastX = 0;
  private lastY = 0;

  private readonly minPitch = -Math.PI / 2 + 0.05;
  private readonly maxPitch =  Math.PI / 2 - 0.05;
  private readonly minDistance = 2;
  private readonly maxDistance = 200;

  private readonly rotateSpeed = 0.005;
  private readonly zoomSpeed = 0.1;

  constructor(options: {
    distance?: number;
    yaw?: number;
    pitch?: number;
    target?: [number, number, number];
  } = {}) {
    this.distance = options.distance ?? 30;
    this.yaw      = options.yaw      ?? Math.PI / 4;
    this.pitch    = options.pitch    ?? Math.PI / 6;
    this.target   = options.target   ?? [0, 0, 0];
  }

  attach(element: HTMLElement): () => void {
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 0)      this.mode = 'rotate';
      else if (e.button === 2) this.mode = 'pan';
      else return;

      this.lastX = e.clientX;
      this.lastY = e.clientY;
      element.style.cursor = this.mode === 'pan' ? 'move' : 'grabbing';
      e.preventDefault();
    };

    const onMouseMove = (e: MouseEvent) => {
      if (this.mode === 'none') return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      if (this.mode === 'rotate') {
        this.yaw   -= dx * this.rotateSpeed;
        this.pitch += dy * this.rotateSpeed;
        this.pitch = Math.max(this.minPitch, Math.min(this.maxPitch, this.pitch));
      } else if (this.mode === 'pan') {
        this.pan(dx, dy);
      }
    };

    const onMouseUp = () => {
      this.mode = 'none';
      element.style.cursor = 'grab';
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = 1 + Math.sign(e.deltaY) * this.zoomSpeed;
      this.distance *= factor;
      this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance));
    };

    // Mencegah context menu muncul saat right-click drag
    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    // ---------- Touch handlers (mobile) ----------
    // Konvensi:
    //   1 jari   → rotate (sama seperti left-drag mouse)
    //   2 jari   → pan (gerak midpoint) + pinch zoom (jarak 2 jari)
    let pinchStart = 0;
    let pinchCamDist = 0;

    const touchDist = (touches: TouchList): number => {
      const dx = touches[0].clientX - touches[1].clientX;
      const dy = touches[0].clientY - touches[1].clientY;
      return Math.hypot(dx, dy);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        this.mode = 'rotate';
        this.lastX = e.touches[0].clientX;
        this.lastY = e.touches[0].clientY;
      } else if (e.touches.length === 2) {
        this.mode = 'pan';
        this.lastX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        this.lastY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        pinchStart = touchDist(e.touches);
        pinchCamDist = this.distance;
      }
      e.preventDefault();
    };

    const onTouchMove = (e: TouchEvent) => {
      if (this.mode === 'none') return;
      e.preventDefault();

      if (e.touches.length === 1 && this.mode === 'rotate') {
        const dx = e.touches[0].clientX - this.lastX;
        const dy = e.touches[0].clientY - this.lastY;
        this.lastX = e.touches[0].clientX;
        this.lastY = e.touches[0].clientY;
        this.yaw   -= dx * this.rotateSpeed;
        this.pitch += dy * this.rotateSpeed;
        this.pitch = Math.max(this.minPitch, Math.min(this.maxPitch, this.pitch));
      } else if (e.touches.length === 2) {
        // Midpoint movement → pan
        const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const dx = cx - this.lastX;
        const dy = cy - this.lastY;
        this.lastX = cx;
        this.lastY = cy;
        this.pan(dx, dy);

        // Jarak 2 jari berubah → pinch zoom
        if (pinchStart > 0) {
          const current = touchDist(e.touches);
          this.distance = pinchCamDist * (pinchStart / current);
          this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance));
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        this.mode = 'none';
      } else if (e.touches.length === 1) {
        // Transisi dari 2-jari ke 1-jari — lanjutkan rotate
        this.mode = 'rotate';
        this.lastX = e.touches[0].clientX;
        this.lastY = e.touches[0].clientY;
      }
    };

    element.style.cursor = 'grab';
    element.addEventListener('mousedown', onMouseDown);
    element.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('touchstart', onTouchStart, { passive: false });
    element.addEventListener('touchmove',  onTouchMove,  { passive: false });
    element.addEventListener('touchend',   onTouchEnd);
    element.addEventListener('touchcancel', onTouchEnd);

    return () => {
      element.removeEventListener('mousedown', onMouseDown);
      element.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('touchstart', onTouchStart);
      element.removeEventListener('touchmove',  onTouchMove);
      element.removeEventListener('touchend',   onTouchEnd);
      element.removeEventListener('touchcancel', onTouchEnd);
    };
  }

  /**
   * Panning: geser `target` di bidang yang sejajar layar kamera.
   *
   * Logika: hitung basis kamera (right, up) di world space,
   * lalu tambahkan perpindahan = -right*dx - up*dy (karena drag kanan
   * menggeser scene ke kanan → target harus bergerak ke kiri relatif
   * terhadap kamera agar scene terlihat tergeser).
   *
   * Kecepatan pan discale dengan distance supaya terasa natural di
   * semua zoom level.
   */
  private pan(dx: number, dy: number): void {
    // Forward = target - eye (arah pandang kamera)
    const eye = this.getPosition();
    let fx = this.target[0] - eye[0];
    let fy = this.target[1] - eye[1];
    let fz = this.target[2] - eye[2];
    const fl = Math.hypot(fx, fy, fz);
    fx /= fl; fy /= fl; fz /= fl;

    // Right = normalize(cross(forward, worldUp))
    const upX = 0, upY = 1, upZ = 0;
    let rx = fy * upZ - fz * upY;
    let ry = fz * upX - fx * upZ;
    let rz = fx * upY - fy * upX;
    const rl = Math.hypot(rx, ry, rz);
    rx /= rl; ry /= rl; rz /= rl;

    // Up' = cross(right, forward) — ortonormal "kamera atas"
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    const speed = this.distance * 0.0015;
    this.target[0] += (-rx * dx + ux * dy) * speed;
    this.target[1] += (-ry * dx + uy * dy) * speed;
    this.target[2] += (-rz * dx + uz * dy) * speed;
  }

  getPosition(): [number, number, number] {
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    return [
      this.target[0] + this.distance * cp * sy,
      this.target[1] + this.distance * sp,
      this.target[2] + this.distance * cp * cy,
    ];
  }

  getViewMatrix(out: Mat4 = mat4.create()): Mat4 {
    const eye = this.getPosition();
    const up: Vec3 = [0, 1, 0];
    return mat4.lookAt(eye, this.target, up, out);
  }
}
