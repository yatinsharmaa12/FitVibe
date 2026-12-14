export const MAX_REPS_PER_SUBMISSION = 1000;
export const MAX_DAILY_REPS = 2000;
export const MAX_ACTIVE_SECONDS_PER_SUBMISSION = 6 * 60 * 60;
export const POINTS_PER_REP = 1;
export const TOKENS_PER_REP = 10;

export type WorkoutReward = {
  points: number;
  tokens: number;
  estimatedActiveCalories: number | null;
};

export type CalorieEstimateInput = {
  met?: number | null;
  weightKg?: number | null;
  activeSeconds?: number | null;
};

export function calculateEstimatedActiveCalories({
  met,
  weightKg,
  activeSeconds,
}: CalorieEstimateInput): number | null {
  if (
    typeof met !== 'number' ||
    !Number.isFinite(met) ||
    met <= 1 ||
    typeof weightKg !== 'number' ||
    !Number.isFinite(weightKg) ||
    weightKg <= 0 ||
    typeof activeSeconds !== 'number' ||
    !Number.isFinite(activeSeconds) ||
    activeSeconds <= 0
  ) {
    return null;
  }

  const calories = ((met - 1) * weightKg * activeSeconds) / 3600;
  return Math.max(0, Math.round(calories));
}

export function calculateWorkoutReward(
  reps: number,
  estimate: CalorieEstimateInput = {}
): WorkoutReward {
  if (!Number.isInteger(reps) || reps <= 0 || reps > MAX_REPS_PER_SUBMISSION) {
    throw new Error('Invalid rep count');
  }

  return {
    points: reps * POINTS_PER_REP,
    tokens: reps * TOKENS_PER_REP,
    estimatedActiveCalories: calculateEstimatedActiveCalories(estimate),
  };
}

/**
 * Percentage of users with strictly fewer points than this user.
 * Returns 0 for an empty collection and a value between 0 and 100.
 */
export function calculatePercentile(totalUsers: number, usersWithFewerPoints: number): number {
  if (!Number.isFinite(totalUsers) || totalUsers <= 0) return 0;
  const lower = Math.max(0, Math.min(totalUsers, usersWithFewerPoints));
  return Math.round((lower / totalUsers) * 1000) / 10;
}
