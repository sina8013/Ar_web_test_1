import { describe, expect, it } from 'vitest';
import { createFailureLimiter, createSignedToken, hashPassword, isLikelyBot, passwordAccessVersion, readSignedToken, safeTokenEqual, verifyPassword } from '../server/lib/security.js';
import { isValidAdminPath, normalizeSettings, normalizeTarget, publicSettings, publicTarget } from '../server/lib/model.js';
import { adminCollection, collectionNeedsBuild, normalizeCollection, publicCollection } from '../server/lib/collection-model.js';

describe('security primitives', () => {
  it('hashes passwords with a random salt and verifies without storing plaintext', async () => {
    const first = await hashPassword('a-strong-password');
    const second = await hashPassword('a-strong-password');
    expect(first).not.toBe(second);
    expect(first).not.toContain('a-strong-password');
    await expect(verifyPassword('a-strong-password', first)).resolves.toBe(true);
    await expect(verifyPassword('wrong-password', first)).resolves.toBe(false);
  });

  it('rejects tampered and expired signed sessions', () => {
    const valid = createSignedToken({ role: 'admin', exp: Date.now() + 1000 }, 'secret');
    expect(readSignedToken(valid, 'secret')?.role).toBe('admin');
    expect(readSignedToken(`${valid}x`, 'secret')).toBeNull();
    expect(readSignedToken(createSignedToken({ exp: Date.now() - 1 }, 'secret'), 'secret')).toBeNull();
  });

  it('uses strict tokens and excludes common crawler user agents', () => {
    expect(safeTokenEqual('same-token', 'same-token')).toBe(true);
    expect(safeTokenEqual('same-token', 'different')).toBe(false);
    expect(isLikelyBot('Googlebot/2.1')).toBe(true);
    expect(isLikelyBot('Mobile Safari')).toBe(false);
  });

  it('changes the card access version whenever its password changes', () => {
    expect(passwordAccessVersion('first-hash')).not.toBe(passwordAccessVersion('second-hash'));
    expect(passwordAccessVersion('first-hash')).toBe(passwordAccessVersion('first-hash'));
  });

  it('locks only after five failed passwords and can be cleared after success', () => {
    const limiter = createFailureLimiter({ limit: 5, lockMs: 15 * 60 * 1000 });
    for (let index = 0; index < 4; index += 1) expect(limiter.fail('card').blocked).toBe(false);
    expect(limiter.fail('card').blocked).toBe(true);
    expect(limiter.check('card').retryAfterSeconds).toBeGreaterThan(0);
    limiter.clear('card');
    expect(limiter.check('card').blocked).toBe(false);
  });
});

describe('public model', () => {
  it('never exposes password hashes in the public card model', () => {
    const target = normalizeTarget({ id: 'one', path: 'card', access: { passwordEnabled: true, passwordHash: 'secret-hash' }, imageUrl: '/image.jpg', mindUrl: '/target.mind', videoUrl: '/video.mp4' });
    const result = publicTarget(target);
    expect(JSON.stringify(result)).not.toContain('secret-hash');
    expect(result.imageUrl).toBe('/image.jpg');
    expect(result.mindUrl).toBe('/target.mind');
    expect(result.videoUrl).toBe('/video.mp4');
  });

  it('normalizes configurable announcement and maintenance content', () => {
    const settings = normalizeSettings({ appName: 'My AR', defaultTheme: 'light', announcement: { enabled: true, message: 'Hello' }, maintenance: { enabled: true, message: 'Soon' } });
    expect(settings.appName).toBe('My AR');
    expect(settings.defaultTheme).toBe('light');
    expect(settings.announcement.enabled).toBe(true);
    expect(settings.maintenance.enabled).toBe(true);
  });

  it('keeps a hidden manager address out of public configuration', () => {
    const hidden = normalizeSettings({ adminPath: 'private-console-42', showManagerLink: false });
    expect(isValidAdminPath(hidden.adminPath)).toBe(true);
    expect(publicSettings(hidden).managerUrl).toBeNull();
    expect(JSON.stringify(publicSettings(hidden))).not.toContain('private-console-42');
    const visible = normalizeSettings({ adminPath: 'private-console-42', showManagerLink: true });
    expect(publicSettings(visible).managerUrl).toBe('/private-console-42');
  });

  it('supports a one-time password choice by the first card visitor', () => {
    const claimable = normalizeTarget({ id: 'claimable', path: 'claim', access: { userCanSetPassword: true } });
    expect(claimable.access.userCanSetPassword).toBe(true);
    expect(claimable.access.passwordEnabled).toBe(false);
    const claimed = normalizeTarget({ ...claimable, access: { userCanSetPassword: true, passwordEnabled: true, passwordHash: 'hash' } });
    expect(claimed.access.userCanSetPassword).toBe(false);
    expect(claimed.access.passwordEnabled).toBe(true);
  });
});

describe('collection model', () => {
  it('keeps target order stable and requires a matching multi-target mind build', () => {
    const draft = normalizeCollection({ id: 'c1', path: 'gallery', targetIds: ['t2', 't1'], maxTrack: 9 });
    expect(draft.maxTrack).toBe(2);
    expect(collectionNeedsBuild(draft)).toBe(true);
    const built = normalizeCollection({ ...draft, mindUrl: '/collection.mind', compiledTargetIds: ['t2', 't1'] });
    expect(collectionNeedsBuild(built)).toBe(false);
    expect(adminCollection(built).access).not.toHaveProperty('passwordHash');
  });

  it('maps collection target indexes to public targets in compiled order', () => {
    const collection = normalizeCollection({ id: 'c1', path: 'gallery', targetIds: ['t2', 't1'], mindUrl: '/collection.mind', compiledTargetIds: ['t2', 't1'] });
    const targets = [normalizeTarget({ id: 't1', name: 'One' }), normalizeTarget({ id: 't2', name: 'Two' })];
    expect(publicCollection(collection, targets).targets.map((target) => target.id)).toEqual(['t2', 't1']);
  });
});
