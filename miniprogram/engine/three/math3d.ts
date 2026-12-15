/**
 * 软件 3D 的向量 / 矩阵基元。
 *
 * 约定：
 *   - 世界坐标 x 向右、y 向上、z 朝向相机；单位是 1080×1920 设计像素（z=0 平面正好 1:1 铺满设计稿）。
 *   - 矩阵用长度为 16 的 Float64Array 按「行主序」存放：m[row*4+col]。
 *   - 为了让每帧零分配，所有函数都要求调用方传入 out 参数；内部临时结果用模块级暂存。
 *
 * 本文件不 import 任何 canvas / wx，可直接被 Node 测试加载。
 */

export type Mat4 = Float64Array;

const TMP0 = new Float64Array(16);
const TMP1 = new Float64Array(16);

export function mat4(): Mat4 {
  const m = new Float64Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

export function mat4Identity(m: Mat4): Mat4 {
  for (let i = 0; i < 16; i += 1) m[i] = 0;
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

export function mat4Copy(dst: Mat4, src: Mat4): Mat4 {
  for (let i = 0; i < 16; i += 1) dst[i] = src[i];
  return dst;
}

/** dst = a × b（行主序右乘），允许 dst 与 a / b 同一块内存 */
export function mat4Multiply(dst: Mat4, a: Mat4, b: Mat4): Mat4 {
  const t = dst === a || dst === b ? TMP0 : dst;
  for (let r = 0; r < 4; r += 1) {
    const r0 = a[r * 4];
    const r1 = a[r * 4 + 1];
    const r2 = a[r * 4 + 2];
    const r3 = a[r * 4 + 3];
    for (let c = 0; c < 4; c += 1) {
      t[r * 4 + c] = r0 * b[c] + r1 * b[4 + c] + r2 * b[8 + c] + r3 * b[12 + c];
    }
  }
  if (t !== dst) mat4Copy(dst, t);
  return dst;
}

/**
 * 直接合成 T × Rz(roll) × Ry(yaw) × Rx(pitch) × S，避免四次矩阵乘法。
 * roll 绕 z（画面内旋转）、yaw 绕 y（左右翻面 / 扇面内收）、pitch 绕 x（俯仰）。
 */
export function mat4FromEuler(
  dst: Mat4,
  tx: number,
  ty: number,
  tz: number,
  roll: number,
  yaw: number,
  pitch: number,
  sx: number,
  sy: number,
  sz: number,
): Mat4 {
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const cy = Math.cos(yaw);
  const sy2 = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  // R = Rz × Ry × Rx
  const m00 = cr * cy - sr * 0;
  const m01 = cr * sy2 * sp - sr * cp;
  const m02 = cr * sy2 * cp + sr * sp;
  const m10 = sr * cy;
  const m11 = sr * sy2 * sp + cr * cp;
  const m12 = sr * sy2 * cp - cr * sp;
  const m20 = -sy2;
  const m21 = cy * sp;
  const m22 = cy * cp;

  dst[0] = m00 * sx;
  dst[1] = m01 * sy;
  dst[2] = m02 * sz;
  dst[3] = tx;
  dst[4] = m10 * sx;
  dst[5] = m11 * sy;
  dst[6] = m12 * sz;
  dst[7] = ty;
  dst[8] = m20 * sx;
  dst[9] = m21 * sy;
  dst[10] = m22 * sz;
  dst[11] = tz;
  dst[12] = 0;
  dst[13] = 0;
  dst[14] = 0;
  dst[15] = 1;
  return dst;
}

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

export function mat4Point(m: Mat4, x: number, y: number, z: number, out: Point3): Point3 {
  out.x = m[0] * x + m[1] * y + m[2] * z + m[3];
  out.y = m[4] * x + m[5] * y + m[6] * z + m[7];
  out.z = m[8] * x + m[9] * y + m[10] * z + m[11];
  return out;
}

/** 只旋转不平移：用于法线（本工程没有非等比缩放 × 法线的高频场景，够用） */
export function mat4Dir(m: Mat4, x: number, y: number, z: number, out: Point3): Point3 {
  out.x = m[0] * x + m[1] * y + m[2] * z;
  out.y = m[4] * x + m[5] * y + m[6] * z;
  out.z = m[8] * x + m[9] * y + m[10] * z;
  return out;
}

/** 矩阵第 3 列（局部 +z 轴）与第 2 列（局部 +y 轴）在世界空间的朝向 */
export function mat4AxisZ(m: Mat4, out: Point3): Point3 {
  out.x = m[2];
  out.y = m[6];
  out.z = m[10];
  return out;
}

export function mat4AxisY(m: Mat4, out: Point3): Point3 {
  out.x = m[1];
  out.y = m[5];
  out.z = m[9];
  return out;
}

export function v3len(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

export function v3norm(out: Point3, x: number, y: number, z: number): Point3 {
  const l = v3len(x, y, z) || 1;
  out.x = x / l;
  out.y = y / l;
  out.z = z / l;
  return out;
}

export function v3dot(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  return ax * bx + ay * by + az * bz;
}

export function v3cross(out: Point3, ax: number, ay: number, az: number, bx: number, by: number, bz: number): Point3 {
  out.x = ay * bz - az * by;
  out.y = az * bx - ax * bz;
  out.z = ax * by - ay * bx;
  return out;
}

export const DEG = Math.PI / 180;

export { TMP1 };
