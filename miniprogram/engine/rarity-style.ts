import type { Rarity } from '../models/word';

export interface RarityStyle {
  main: string;
  alt: string;
  spark: string;
  /** 三层光透明度（方案 6.5） */
  bloom: number;
  rim: number;
  halo: number;
  particles: number;
}

export const RARITY_STYLE: Record<Rarity, RarityStyle> = {
  N: { main: '#94A3B8', alt: '#CBD5E1', spark: '#E2E8F0', bloom: 0.16, rim: 0.1, halo: 0.06, particles: 0 },
  R: { main: '#3B82F6', alt: '#93C5FD', spark: '#DBEAFE', bloom: 0.28, rim: 0.22, halo: 0.14, particles: 8 },
  SR: { main: '#A855F7', alt: '#D8B4FE', spark: '#F3E8FF', bloom: 0.4, rim: 0.34, halo: 0.24, particles: 16 },
  SSR: { main: '#F59E0B', alt: '#FDE68A', spark: '#FFF7ED', bloom: 0.56, rim: 0.48, halo: 0.38, particles: 28 },
};

export function styleOf(rarity: Rarity): RarityStyle {
  return RARITY_STYLE[rarity] || RARITY_STYLE.N;
}
