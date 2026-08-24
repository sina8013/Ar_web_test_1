export const REFADE_AFTER_MS = 3000;

export const shouldFadeIn = ({ fadeEnabled, hasBeenFound, lastLostAt, now }) => (
  Boolean(fadeEnabled) && (!hasBeenFound || lastLostAt === null || now - lastLostAt > REFADE_AFTER_MS)
);

export const shouldContinueVideoWhenLost = (audio) => audio.behavior === 'continuous' && audio.source === 'video';
