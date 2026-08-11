export const isCameraEnvironmentSupported = ({ isSecureContext, mediaDevices }) =>
  Boolean(isSecureContext && mediaDevices?.getUserMedia);
