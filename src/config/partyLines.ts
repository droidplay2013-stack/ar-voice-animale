/**
 * What the genie says at the party.
 *
 * Config rather than code, for the same reason `guideLines.ts` is: these are
 * recorded at build time, and the recorder has to be able to read them without
 * loading the scene they belong to.
 *
 * Fixed strings rather than rows in the phrase bank, because they are not
 * things a child chooses between — they are what the genie says about its own
 * state. There is exactly one line per mood and no variation, since a genie
 * that phrases its invitation differently each time is a genie the child has to
 * re-read rather than recognise.
 */
export const PARTY_LINES = {
  /** Waiting: the child has not put any music on yet. */
  invite: 'شغّل الموسيقى لنرقص معاً! 🎵',
  /** The music started. */
  dance: 'هيا نرقص معاً! 💃',
  /** Kept for when a track ends rather than being stopped. */
  stopped: 'انتهت الأغنية… شغّل واحدة أخرى!',
} as const;
