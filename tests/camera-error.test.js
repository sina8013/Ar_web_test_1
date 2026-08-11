import { describe, expect, it } from 'vitest';
import { isCameraEnvironmentSupported } from '../src/utils/camera-error.js';

describe('camera environment support', () => {
  it('requires both a secure context and getUserMedia', () => {
    expect(isCameraEnvironmentSupported({ isSecureContext: true, mediaDevices: { getUserMedia() {} } })).toBe(true);
    expect(isCameraEnvironmentSupported({ isSecureContext: false, mediaDevices: { getUserMedia() {} } })).toBe(false);
    expect(isCameraEnvironmentSupported({ isSecureContext: true, mediaDevices: undefined })).toBe(false);
  });
});
