import { activityKey } from '../domain/coachCache';
import { db } from './db';

export async function coachActivity(date: string) {
  const sessions = await db.workoutSessions.where('date').equals(date).toArray();
  const ids = sessions.map(s => s.id);
  const [exercises, cardio] = await Promise.all([
    db.workoutExercises.where('sessionId').anyOf(ids).toArray(),
    db.cardioRecords.where('sessionId').anyOf(ids).toArray(),
  ]);
  const sets = await db.workoutSets.where('workoutExerciseId').anyOf(exercises.map(e => e.id)).toArray();
  return activityKey(date, sessions, sets, cardio);
}
