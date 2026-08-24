import { describe, expect, it } from 'vitest';
import { shouldContinueVideoWhenLost, shouldFadeIn } from '../src/ar/media-policy.js';

describe('AR media policy', () => {
  it('fades on first scan and only after tracking is lost for more than 3 seconds', () => {
    expect(shouldFadeIn({ fadeEnabled: true, hasBeenFound: false, lastLostAt: null, now: 100 })).toBe(true);
    expect(shouldFadeIn({ fadeEnabled: true, hasBeenFound: true, lastLostAt: 100, now: 3100 })).toBe(false);
    expect(shouldFadeIn({ fadeEnabled: true, hasBeenFound: true, lastLostAt: 100, now: 3101 })).toBe(true);
    expect(shouldFadeIn({ fadeEnabled: false, hasBeenFound: false, lastLostAt: null, now: 100 })).toBe(false);
  });

  it('keeps video running only for continuous video-audio mode', () => {
    expect(shouldContinueVideoWhenLost({ source: 'video', behavior: 'continuous' })).toBe(true);
    expect(shouldContinueVideoWhenLost({ source: 'custom', behavior: 'continuous' })).toBe(false);
    expect(shouldContinueVideoWhenLost({ source: 'video', behavior: 'restart' })).toBe(false);
  });
});
