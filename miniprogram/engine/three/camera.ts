/**
 * 透视相机：围绕舞台上一点做「推近 + 轻微环绕 + 俯仰」，输出针孔投影。
 *
 * 投影完全在 1080×1920 设计坐标里做（focal 以设计像素为单位）：
 *   screen.x = 540 + xc * focal / zc
 *   screen.y = 960 - yc * focal / zc
 * 因此设计坐标里 z=0 的平面在「相机距离 = focal」时正好 1:1。
 * 画布尺寸变化由 screen.ts 的 fit 统一缩放，相机本身不感知设备。
 *
 * 纯数学，无 canvas 依赖，可直接 Node 测试。
 */
import { DEG } from './math3d';

export interface CameraRig {
  /** 机位到目标点的距离（设计像素） */
  dist: number;
  /** 水平环绕角（弧度），正值相机绕到右侧 */
  yaw: number;
  /** 俯仰角（弧度），正值从上往下看 */
  pitch: number;
  /** 画面内滚转（弧度），用于落地震动 */
  roll: number;
  fovY: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  shakeX: number;
  shakeY: number;
}

export function defaultRig(): CameraRig {
  return {
    dist: 2380,
    yaw: 0,
    pitch: 8 * DEG,
    roll: 0,
    fovY: 38 * DEG,
    targetX: 0,
    targetY: -40,
    targetZ: 0,
    shakeX: 0,
    shakeY: 0,
  };
}

export interface CameraView {
  ex: number;
  ey: number;
  ez: number;
  /** 相机右 / 上 / 前三个基向量 */
  rx: number;
  ry: number;
  rz: number;
  ux: number;
  uy: number;
  uz: number;
  fx: number;
  fy: number;
  fz: number;
  focal: number;
  cx: number;
  cy: number;
  near: number;
  fovY: number;
  dist: number;
}

export function createView(): CameraView {
  return {
    ex: 0,
    ey: 0,
    ez: 0,
    rx: 1,
    ry: 0,
    rz: 0,
    ux: 0,
    uy: 1,
    uz: 0,
    fx: 0,
    fy: 0,
    fz: -1,
    focal: 2788,
    cx: 540,
    cy: 960,
    near: 120,
    fovY: 38 * DEG,
    dist: 2380,
  };
}

/** 由机位参数算出基向量与焦距；w / h 为设计稿尺寸（1080×1920） */
export function updateView(view: CameraView, rig: CameraRig, w: number, h: number): CameraView {
  const cp = Math.cos(rig.pitch);
  const sp = Math.sin(rig.pitch);
  const cy = Math.cos(rig.yaw);
  const sy = Math.sin(rig.yaw);

  // 机位 = 目标点 + 球坐标偏移（从 +z 方向绕 y 旋转 yaw，再抬高 pitch）
  const ex = rig.targetX + sy * cp * rig.dist + rig.shakeX;
  const ey = rig.targetY + sp * rig.dist + rig.shakeY;
  const ez = rig.targetZ + cy * cp * rig.dist;

  view.ex = ex;
  view.ey = ey;
  view.ez = ez;

  // forward = target - eye（归一化）
  let fx = rig.targetX - ex;
  let fy = rig.targetY - ey;
  let fz = rig.targetZ - ez;
  const fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
  fx /= fl;
  fy /= fl;
  fz /= fl;

  // right = normalize(cross(forward, worldUp))，再叠加滚转
  let rx = -fz;
  let ry = 0;
  let rz = fx;
  const rl = Math.sqrt(rx * rx + rz * rz) || 1;
  rx /= rl;
  rz /= rl;

  // up = cross(right, forward)
  let ux = ry * fz - rz * fy;
  let uy = rz * fx - rx * fz;
  let uz = rx * fy - ry * fx;

  if (rig.roll) {
    const cr = Math.cos(rig.roll);
    const sr = Math.sin(rig.roll);
    const nrx = rx * cr + ux * sr;
    const nry = ry * cr + uy * sr;
    const nrz = rz * cr + uz * sr;
    const nux = ux * cr - rx * sr;
    const nuy = uy * cr - ry * sr;
    const nuz = uz * cr - rz * sr;
    rx = nrx;
    ry = nry;
    rz = nrz;
    ux = nux;
    uy = nuy;
    uz = nuz;
  }

  view.rx = rx;
  view.ry = ry;
  view.rz = rz;
  view.ux = ux;
  view.uy = uy;
  view.uz = uz;
  view.fx = fx;
  view.fy = fy;
  view.fz = fz;

  view.focal = h * 0.5 / Math.tan(rig.fovY * 0.5);
  view.cx = w * 0.5;
  view.cy = h * 0.5;
  view.fovY = rig.fovY;
  view.dist = rig.dist;
  return view;
}

export interface ProjPoint {
  x: number;
  y: number;
  /** 相机空间深度（正值在相机前方） */
  z: number;
}

export function createProj(): ProjPoint {
  return { x: 0, y: 0, z: 0 };
}

/** 世界坐标 → 设计坐标；返回 false 表示点在相机背后（调用方应跳过该面） */
export function project(view: CameraView, x: number, y: number, z: number, out: ProjPoint): boolean {
  const dx = x - view.ex;
  const dy = y - view.ey;
  const dz = z - view.ez;
  const zc = dx * view.fx + dy * view.fy + dz * view.fz;
  if (zc < view.near) return false;
  const s = view.focal / zc;
  out.x = view.cx + (dx * view.rx + dy * view.ry + dz * view.rz) * s;
  out.y = view.cy - (dx * view.ux + dy * view.uy + dz * view.uz) * s;
  out.z = zc;
  return true;
}

/** 相机空间深度（不做投影），用于深度排序与背面剔除 */
export function depthOf(view: CameraView, x: number, y: number, z: number): number {
  return (x - view.ex) * view.fx + (y - view.ey) * view.fy + (z - view.ez) * view.fz;
}

/** 世界空间「朝相机」的视线向量（未归一化，从点指向机位） */
export function viewVector(view: CameraView, x: number, y: number, z: number, out: { x: number; y: number; z: number }): void {
  out.x = view.ex - x;
  out.y = view.ey - y;
  out.z = view.ez - z;
}

/** 某个世界尺寸在该深度上占多少设计像素（billboard 与粒子尺寸随距离衰减都用它） */
export function sizeAt(view: CameraView, worldSize: number, depth: number): number {
  return (worldSize * view.focal) / (depth > view.near ? depth : view.near);
}
