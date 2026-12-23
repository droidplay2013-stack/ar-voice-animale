/**
 * Whether a pointer landed on a control rather than on the room.
 *
 * **One definition, because two of them disagreed and the disagreement was the
 * bug.** The simulator has always had this test and used it to leave native
 * dragging alone on sliders. The real session had nothing of the kind: WebXR
 * raises `select` for a tap anywhere on the screen, DOM overlay and all, so
 * every press of «اضغط لتتكلم» — and of every other button in the HUD — also
 * moved the scene to wherever the phone happened to be pointing and reset the
 * dog where it stood. Reported as «عند الضغط على أي زر يأخذ كأنه تتش للشاشة
 * فيحرك المشهد».
 *
 * `.tuning` and `.dials` are listed as well as their buttons: both are panels
 * a finger travels *inside*, across padding and gaps that belong to no control,
 * and a slider released over its own border is not a tap on the room.
 */
const CONTROLS = 'button, input, select, textarea, a, label, .tuning, .dials, .noises, .legend';

export function isInterfaceTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(CONTROLS) !== null;
}
