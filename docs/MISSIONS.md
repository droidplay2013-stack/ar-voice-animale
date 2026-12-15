# Missions

> Status: **planned** — phase 10. Phase 0 defines the data model in
> `src/missions/Mission.ts`.

## Idea

A mission is a short list of things to ask the animal to do. The child hears and
reads the instruction, says it in Arabic, and the mission ticks forward.

```
Mission: «صديقي المطيع»
  1. اطلب من الكلب أن يجلس        → SIT
  2. اطلب منه أن يقفز مرتين       → JUMP ×2
  3. اطلب منه أن يجيب الكرة       → FETCH ball
Reward: ⭐⭐
```

## Data model

Missions are **data, not code**:

```ts
interface MissionStep {
  instruction: string;          // Arabic, shown and spoken
  requiredAction: CommandAction;
  requiredTarget?: string;
  repetitions?: number;         // default 1
}
```

Adding a mission = adding one object to the mission list. No game logic changes.

## How progress is tracked

`MissionEngine` subscribes to `command:completed` — the fact emitted by the
executor — and compares each successful outcome with the current step. It never
listens to speech and never inspects the animal.

```
Game.performCommand ──command:heard──► MissionEngine ──mission:progress──► UI
```

This is why missions cannot be cheated by a UI button or fooled by a failed
command: only genuinely executed actions produce the event.

## Rewards

Stars per mission (1–3), stored in `localStorage` behind a small
`ProgressStore` so the storage mechanism can be swapped. Progress is per-device
and anonymous — no accounts, no personal data, appropriate for children.

## Failure

Missions have no fail state by design; a child can retry forever. `mission:failed`
exists only for explicit abandonment (leaving the AR session mid-mission).
