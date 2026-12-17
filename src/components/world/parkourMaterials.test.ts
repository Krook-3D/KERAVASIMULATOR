import { describe, expect, it } from 'vitest';
import { fieldStats } from './parkourMaterials';

const MATS = ['concrete', 'brick', 'granite', 'steel', 'paint', 'wood', 'container'] as const;

describe('parkour surface textures', () => {
  for (const m of MATS)
    it(`${m}: finite fields in a sane range and a positive tile size`, () => {
      const s = fieldStats(m);
      expect(s.nan).toBe(0);
      expect(s.lo).toBeGreaterThan(-2);
      expect(s.hi).toBeLessThan(3);
      expect(s.tile).toBeGreaterThan(0);
    });
});
