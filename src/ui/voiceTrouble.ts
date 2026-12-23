/**
 * Why asking out loud is not working, in words an adult can read back.
 *
 * **Nothing in the game said this.** `voice:error` had exactly one subscriber,
 * the developer panel, so a recogniser that could not run failed in silence:
 * the chip went on inviting the child to speak, the genie went on waiting, and
 * from outside the mode it looked the same as a child who was not speaking
 * loudly enough. Four rounds of a reported fault were spent on the matcher and
 * on the handover while the one code that would have named it was the one code
 * nothing ever showed.
 *
 * `network` is the case worth the whole file. Chrome does not recognise speech
 * on the device — it sends the audio to Google and reads the words back — so a
 * phone on a development server over the local network, with no route out, can
 * hear perfectly and transcribe nothing, for ever, with no sign of why.
 *
 * **Not written for the child.** A four-year-old cannot read it, and the
 * project's standing rule is that a missing microphone is not a problem to
 * invent for them. It is written for whoever is holding the phone, in the one
 * place they are already looking, and only for a failure that asking again
 * will not fix. A quiet room is not one of those.
 */

import { SpeechErrorCode } from '@/voice/SpeechRecognizer';

/**
 * The line to show, or `undefined` when the failure is ordinary.
 *
 * `message` carries the browser's own code when it gave no text of its own,
 * which is the whole diagnostic value in the unknown case: `audio-capture`
 * means another app has the device, and no sentence invented here would say
 * that as precisely as the word itself.
 */
export function voiceTroubleLine(code: string, message?: string): string | undefined {
  switch (code) {
    case SpeechErrorCode.Network:
      // **It does not mean the phone is offline, and saying so sent somebody
      // looking at their router.** Reported from the deployed game: «يقول لا
      // يصل الإنترنت مع أنه شابك إنترنت». Chrome does not recognise speech on
      // the device — it ships the audio to Google and reads the words back —
      // so this code means Chrome could not reach *that service*, which
      // happens on a perfectly good connection: a network or a country that
      // blocks it, or an Android with its speech service switched off.
      //
      // The game now hears the other way by itself when the server holds a
      // key, so whoever still sees this line has no second way to hear. It
      // therefore names the one thing they can actually do.
      return 'تعذّر الوصول إلى خدمة التعرّف… اختر «الخادم» في حالة الجهاز';
    case SpeechErrorCode.PermissionDenied:
      return 'الميكروفون غير مسموح';
    case SpeechErrorCode.NotSupported:
      // Two causes, and the adult can act on the difference: a browser with no
      // recognition at all, or a device with no pack for the language this
      // lesson is in — which is the English alphabet on a phone set up in
      // Arabic, and is why the message is carried through rather than dropped.
      return message === 'language-not-supported'
        ? 'الجهاز لا يعرف لغة هذا الدرس… اختر بالأزرار'
        : 'هذا المتصفح لا يسمع';
    case SpeechErrorCode.Unknown:
      return `تعذّر السمع: ${message?.trim() || 'سبب غير معروف'}`;
    // A quiet room and a session this game ended itself. Saying either would
    // be noise, and `aborted` happens every time the genie speaks.
    default:
      return undefined;
  }
}
