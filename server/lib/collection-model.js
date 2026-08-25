import { clamp, normalizeAccess, normalizePath, publicTarget } from './model.js';

export const normalizeCollectionAudio = (audio = {}) => ({
  source: ['none', 'video', 'custom'].includes(audio.source) ? audio.source : 'video',
  trigger: ['always', 'target-stop', 'target-continue'].includes(audio.trigger) ? audio.trigger : 'target-stop',
  multiPolicy: ['latest', 'largest', 'handoff', 'all'].includes(audio.multiPolicy) ? audio.multiPolicy : 'latest',
  volume: clamp(audio.volume, 0, 1, 1),
  customUrl: typeof audio.customUrl === 'string' ? audio.customUrl : null,
});

export const normalizeCollection = (collection = {}) => {
  const targetIds = [...new Set(Array.isArray(collection.targetIds) ? collection.targetIds.filter((id) => typeof id === 'string') : [])].slice(0, 30);
  const compiledTargetIds = Array.isArray(collection.compiledTargetIds) ? collection.compiledTargetIds.filter((id) => typeof id === 'string') : [];
  return {
    ...collection,
    id: String(collection.id || ''),
    name: String(collection.name || 'کالکشن جدید').trim().slice(0, 80) || 'کالکشن جدید',
    path: normalizePath(collection.path),
    targetIds,
    maxTrack: Math.min(Math.max(1, targetIds.length), Math.round(clamp(collection.maxTrack, 1, 4, 1))),
    coverUrl: typeof collection.coverUrl === 'string' ? collection.coverUrl : null,
    mindUrl: typeof collection.mindUrl === 'string' ? collection.mindUrl : null,
    compiledTargetIds,
    audio: normalizeCollectionAudio(collection.audio),
    access: normalizeAccess(collection.access),
    createdAt: collection.createdAt || new Date().toISOString(),
  };
};

export const collectionNeedsBuild = (collection) => !collection.mindUrl
  || collection.targetIds.length === 0
  || collection.targetIds.some((id, index) => collection.compiledTargetIds[index] !== id)
  || collection.compiledTargetIds.length !== collection.targetIds.length;

export const adminCollection = (collection) => ({
  ...collection,
  needsBuild: collectionNeedsBuild(collection),
  access: {
    passwordEnabled: collection.access.passwordEnabled,
    hasPassword: Boolean(collection.access.passwordHash),
    userCanSetPassword: collection.access.userCanSetPassword,
  },
});

export const publicCollection = (collection, targets) => ({
  id: collection.id,
  name: collection.name,
  path: collection.path,
  maxTrack: collection.maxTrack,
  coverUrl: collection.coverUrl,
  mindUrl: collection.mindUrl,
  audio: collection.audio,
  targets: collection.targetIds.map((id) => targets.find((target) => target.id === id)).filter(Boolean).map(publicTarget),
});
