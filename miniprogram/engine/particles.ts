/** 粒子池：预分配、零每帧分配（方案 6.6 帧预算） */
export interface Particle {
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
}

export class ParticlePool {
  items: Particle[] = [];
  capacity: number;

  constructor(capacity = 64) {
    this.capacity = capacity;
    for (let i = 0; i < capacity; i++) {
      this.items.push({
        alive: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 2,
        color: '#ffffff',
        gravity: 0,
      });
    }
  }

  spawnBurst(x: number, y: number, count: number, color: string, speed = 220, gravity = 0.14): void {
    let spawned = 0;
    for (const p of this.items) {
      if (spawned >= count) break;
      if (p.alive) continue;
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.45 + Math.random() * 0.75);
      p.alive = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * v;
      p.vy = Math.sin(angle) * v - speed * 0.25;
      p.maxLife = 480 + Math.random() * 420;
      p.life = p.maxLife;
      p.size = 1.6 + Math.random() * 3.2;
      p.color = color;
      p.gravity = gravity;
      spawned++;
    }
  }

  update(dtMs: number): void {
    const dt = dtMs / 1000;
    for (const p of this.items) {
      if (!p.alive) continue;
      p.life -= dtMs;
      if (p.life <= 0) {
        p.alive = false;
        continue;
      }
      p.vy += p.gravity * 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  draw(ctx: any): void {
    for (const p of this.items) {
      if (!p.alive) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.6 + alpha * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  clear(): void {
    for (const p of this.items) p.alive = false;
  }

  get aliveCount(): number {
    let n = 0;
    for (const p of this.items) if (p.alive) n++;
    return n;
  }
}
