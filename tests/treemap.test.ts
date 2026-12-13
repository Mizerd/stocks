import { describe, expect, it } from 'vitest';
import { treemap } from '../src/lib/treemap';

describe('treemap', () => {
  it('fills the box with areas in proportion to the weights', () => {
    const weights = [40, 25, 15, 10, 5, 3, 2];
    const rects = treemap(weights, 300, 200);
    expect(rects).toHaveLength(weights.length);
    rects.forEach((rectangle, i) => {
      expect(rectangle.w * rectangle.h).toBeCloseTo((weights[i] / 100) * 300 * 200, 6);
      expect(rectangle.x).toBeGreaterThanOrEqual(-1e-9);
      expect(rectangle.y).toBeGreaterThanOrEqual(-1e-9);
      expect(rectangle.x + rectangle.w).toBeLessThanOrEqual(300 + 1e-9);
      expect(rectangle.y + rectangle.h).toBeLessThanOrEqual(200 + 1e-9);
    });
  });

  it('lays equal weights out as a grid of near squares', () => {
    const rects = treemap(Array(16).fill(1), 400, 400);
    for (const rectangle of rects) expect(Math.max(rectangle.w / rectangle.h, rectangle.h / rectangle.w)).toBeLessThan(1.6);
  });
});
