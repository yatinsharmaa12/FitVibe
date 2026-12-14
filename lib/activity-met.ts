import type { SupportedExercise } from '@/lib/challenges';

export type ActivityMet = {
  met: number;
  compendiumCode: string;
  description: string;
};

export const ACTIVITY_MET: Record<SupportedExercise, ActivityMet> = {
  'Push-Up': {
    met: 3.0,
    compendiumCode: '02056',
    description:
      'Body weight resistance exercises (e.g., squat, lunge, push-up, crunch), general',
  },
  'Pull-Up': {
    met: 7.5,
    compendiumCode: '02020',
    description:
      'Calisthenics (e.g., pushups, sit ups, pull-ups, jumping jacks, burpees), vigorous effort',
  },
  Squat: {
    met: 5.0,
    compendiumCode: '02052',
    description: 'Resistance (weight) training, squats, deadlift, slow or explosive effort',
  },
  'Shoulder Press': {
    met: 3.5,
    compendiumCode: '02054',
    description:
      'Resistance (weight) training, multiple exercises, 8-15 reps at varied resistance',
  },
  'Bicep Curl': {
    met: 3.5,
    compendiumCode: '02054',
    description:
      'Resistance (weight) training, multiple exercises, 8-15 reps at varied resistance',
  },
};

export function getMetForExercise(exercise: string): number | null {
  const entry = ACTIVITY_MET[exercise as SupportedExercise];
  return entry ? entry.met : null;
}

export function getActivityMet(exercise: string): ActivityMet | null {
  return ACTIVITY_MET[exercise as SupportedExercise] ?? null;
}
