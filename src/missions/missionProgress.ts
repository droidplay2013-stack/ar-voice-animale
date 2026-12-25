import { MISSIONS } from '@/config/missions';

/**
 * Which missions have been finished on this phone.
 *
 * On the phone and nowhere else: no account, no name, nothing sent. Defensive
 * in the way the other stored settings are, because a browser may refuse
 * storage outright — and then the missions simply play from the start.
 */
const KEY = 'ar-voice-animals:missions-done';

export function readCompletedMissions(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(globalThis.localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(stored)) return new Set();
    return new Set(MISSIONS.map((mission) => mission.id).filter((id) => stored.includes(id)));
  } catch {
    return new Set();
  }
}

export function rememberMission(id: string): void {
  try {
    const done = new Set(readCompletedMissions()).add(id);
    globalThis.localStorage.setItem(KEY, JSON.stringify([...done]));
  } catch {
    // Refused storage costs the stars their memory and nothing else.
  }
}

/** Stars earned so far. Replaying a finished mission does not add to them. */
export function starsEarned(): number {
  const done = readCompletedMissions();
  return MISSIONS.reduce((sum, mission) => sum + (done.has(mission.id) ? mission.reward : 0), 0);
}
