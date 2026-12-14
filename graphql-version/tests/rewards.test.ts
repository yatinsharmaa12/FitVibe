import { describe, expect, it } from 'vitest';
import {
  calculateEstimatedActiveCalories,
  calculatePercentile,
  calculateWorkoutReward,
} from '@/lib/rewards';

describe('calculateWorkoutReward', () => {
  it('awards 1 point and 10 tokens per rep and skips calories without inputs', () => {
    expect(calculateWorkoutReward(3)).toEqual({
      points: 3,
      tokens: 30,
      estimatedActiveCalories: null,
    });
  });

  it('adds estimated active calories when MET, weight and active time are present', () => {
    expect(
      calculateWorkoutReward(10, { met: 7.5, weightKg: 70, activeSeconds: 3600 })
    ).toEqual({ points: 10, tokens: 100, estimatedActiveCalories: 455 });
  });

  it('still awards points and tokens when the calorie estimate is skipped', () => {
    const reward = calculateWorkoutReward(4, { met: 7.5, weightKg: 70 });
    expect(reward.points).toBe(4);
    expect(reward.tokens).toBe(40);
    expect(reward.estimatedActiveCalories).toBeNull();
  });

  it('rejects non-positive, fractional and oversized rep counts', () => {
    expect(() => calculateWorkoutReward(0)).toThrow();
    expect(() => calculateWorkoutReward(-5)).toThrow();
    expect(() => calculateWorkoutReward(1.5)).toThrow();
    expect(() => calculateWorkoutReward(5000)).toThrow();
  });
});

describe('calculateEstimatedActiveCalories', () => {
  it('uses (MET - 1) * weightKg * activeSeconds / 3600 and rounds', () => {
    expect(
      calculateEstimatedActiveCalories({ met: 3.5, weightKg: 80, activeSeconds: 600 })
    ).toBe(33);
  });

  it('returns null when any required factor is missing or invalid', () => {
    expect(calculateEstimatedActiveCalories({ weightKg: 70, activeSeconds: 600 })).toBeNull();
    expect(calculateEstimatedActiveCalories({ met: 7.5, activeSeconds: 600 })).toBeNull();
    expect(calculateEstimatedActiveCalories({ met: 7.5, weightKg: 70 })).toBeNull();
    expect(
      calculateEstimatedActiveCalories({ met: 7.5, weightKg: 70, activeSeconds: 0 })
    ).toBeNull();
    expect(
      calculateEstimatedActiveCalories({ met: 1, weightKg: 70, activeSeconds: 600 })
    ).toBeNull();
  });
});

describe('calculatePercentile', () => {
  it('returns the percentage of users with fewer points', () => {
    expect(calculatePercentile(100, 99)).toBe(99);
    expect(calculatePercentile(100, 0)).toBe(0);
  });

  it('handles empty and invalid collections', () => {
    expect(calculatePercentile(0, 0)).toBe(0);
    expect(calculatePercentile(Number.NaN, 5)).toBe(0);
  });

  it('clamps out-of-range values', () => {
    expect(calculatePercentile(10, 50)).toBe(100);
    expect(calculatePercentile(10, -1)).toBe(0);
  });
});
