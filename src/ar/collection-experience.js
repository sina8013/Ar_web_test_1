import * as THREE from 'three';
import { MindARThree } from 'mind-ar/dist/mindar-image-three.prod.js';
import { shouldFadeIn } from './media-policy.js';
import { observeARViewport } from './viewport-sync.js';

const DEFAULT_DISPLAY = { opacity: 1, scale: 1.045, feather: 0.055, fadeEnabled: false, fadeDuration: 0.8 };
const colorFromHex = (hex) => {
  const value = Number.parseInt(String(hex || '#00ff00').replace('#', ''), 16);
  return new THREE.Vector3(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
};
const createVideo = (src, volume) => {
  const video = document.createElement('video'); video.src = src; video.loop = true; video.preload = 'auto'; video.muted = true; video.volume = volume;
  video.crossOrigin = 'anonymous'; video.setAttribute('playsinline', ''); video.setAttribute('webkit-playsinline', ''); return video;
};
const createCustomAudio = (audio) => {
  if (audio.source !== 'custom' || !audio.customUrl) return null;
  const element = new Audio(audio.customUrl); element.loop = true; element.preload = 'auto'; element.volume = audio.volume; return element;
};
const createMaterial = (video, target, state) => {
  const display = { ...DEFAULT_DISPLAY, ...target.display };
  const texture = new THREE.VideoTexture(video); texture.colorSpace = THREE.SRGBColorSpace; texture.minFilter = THREE.LinearFilter; texture.magFilter = THREE.LinearFilter;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      videoMap: { value: texture }, texel: { value: new THREE.Vector2(1 / (video.videoWidth || 720), 1 / (video.videoHeight || 720)) },
      videoOpacity: { value: display.opacity }, fadeMultiplier: { value: 1 }, edgeFeather: { value: display.feather },
      useChroma: { value: target.videoMode === 'chroma' ? 1 : 0 }, chromaColor: { value: colorFromHex(target.chromaKey) },
    },
    vertexShader: 'varying vec2 videoUv; void main(){ videoUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `
      uniform sampler2D videoMap; uniform vec2 texel; uniform float videoOpacity;
      uniform float fadeMultiplier; uniform float edgeFeather; uniform float useChroma;
      uniform vec3 chromaColor; varying vec2 videoUv;
      void main(){
        float edge=min(min(videoUv.x,1.0-videoUv.x),min(videoUv.y,1.0-videoUv.y));
        float blurStrength=1.0-smoothstep(0.015,0.12,edge); vec2 spread=texel*mix(0.5,7.0,blurStrength);
        vec4 color=texture2D(videoMap,videoUv)*0.28;
        color+=texture2D(videoMap,videoUv+vec2(spread.x,0.0))*0.12; color+=texture2D(videoMap,videoUv-vec2(spread.x,0.0))*0.12;
        color+=texture2D(videoMap,videoUv+vec2(0.0,spread.y))*0.12; color+=texture2D(videoMap,videoUv-vec2(0.0,spread.y))*0.12;
        color+=texture2D(videoMap,videoUv+spread)*0.06; color+=texture2D(videoMap,videoUv-spread)*0.06;
        color+=texture2D(videoMap,videoUv+vec2(spread.x,-spread.y))*0.06; color+=texture2D(videoMap,videoUv+vec2(-spread.x,spread.y))*0.06;
        float featherAlpha=edgeFeather<0.001?1.0:smoothstep(0.0,edgeFeather,edge);
        float chromaAlpha=mix(1.0,smoothstep(0.08,0.28,distance(color.rgb,chromaColor)),useChroma);
        color.a*=featherAlpha*videoOpacity*fadeMultiplier*chromaAlpha; gl_FragColor=color;
      }`,
    side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
  });
  state.material = material; state.display = display;
  return material;
};

export class CollectionARExperience {
  constructor({ container, targetSrc, targets, maxTrack = 1, audio = {}, cameraStream = null, onFound, onLost, onError }) {
    this.container = container; this.targetSrc = targetSrc; this.targets = targets; this.maxTrack = Math.max(1, Math.min(4, Math.round(maxTrack)));
    this.audio = { source: 'video', trigger: 'target-stop', multiPolicy: 'latest', volume: 1, customUrl: null, ...audio };
    this.cameraStream = cameraStream; this.onFound = onFound; this.onLost = onLost; this.onError = onError;
    this.states = targets.map((target) => ({ target, video: createVideo(target.videoSrc, this.audio.volume), found: false, foundAt: 0, lastLostAt: null, hasBeenFound: false, fadeFrame: null }));
    this.customAudio = createCustomAudio(this.audio); this.running = false; this.animationFrame = null; this.audioFocus = null; this.lastFocusCheck = 0;
  }

  unlockMedia() {
    [...this.states.map((state) => state.video), this.customAudio].filter(Boolean).forEach((media) => {
      const promise = media.play(); if (promise?.then) promise.then(() => { media.pause(); media.currentTime = 0; }).catch(() => undefined);
    });
  }

  async start() {
    this.mindar = new MindARThree({ container: this.container, imageTargetSrc: this.targetSrc, maxTrack: this.maxTrack, uiLoading: 'no', uiScanning: 'no', uiError: 'no', warmupTolerance: 3, missTolerance: 8, filterMinCF: 0.0005, filterBeta: 0.002 });
    if (this.cameraStream?.active) this.mindar._startVideo = () => new Promise((resolve) => {
      const cameraVideo = document.createElement('video'); cameraVideo.autoplay = true; cameraVideo.muted = true; cameraVideo.setAttribute('playsinline', ''); cameraVideo.style.cssText = 'position:absolute;top:0;left:0;z-index:-2';
      cameraVideo.srcObject = this.cameraStream; this.mindar.video = cameraVideo; this.container.appendChild(cameraVideo);
      const ready = () => { cameraVideo.width = cameraVideo.videoWidth; cameraVideo.height = cameraVideo.videoHeight; resolve(); };
      if (cameraVideo.readyState >= 1) ready(); else cameraVideo.addEventListener('loadedmetadata', ready, { once: true }); cameraVideo.play().catch(() => undefined);
    });
    const { renderer, scene, camera } = this.mindar;
    this.states.forEach((state, index) => {
      const anchor = this.mindar.addAnchor(index); state.anchor = anchor;
      const display = { ...DEFAULT_DISPLAY, ...state.target.display }; const material = createMaterial(state.video, state.target, state);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(display.scale, (state.target.ratio || 1) * display.scale), material); plane.position.z = 0.003; anchor.group.add(plane);
      anchor.onTargetFound = () => this.handleFound(index); anchor.onTargetLost = () => this.handleLost(index);
    });
    try {
      await this.mindar.start(); this.running = true;
      this.stopViewportSync = observeARViewport(this.mindar);
      if (this.customAudio && this.audio.trigger === 'always') this.customAudio.play().catch(() => undefined);
      const render = (now) => { this.animationFrame = requestAnimationFrame(render); if (this.audio.source === 'video' && this.audio.multiPolicy === 'largest' && now - this.lastFocusCheck > 180) { this.lastFocusCheck = now; this.updateVideoFocus(camera); } renderer.render(scene, camera); };
      render(performance.now());
    } catch (error) { this.dispose(); this.onError?.(error); throw error; }
  }

  handleFound(index) {
    const state = this.states[index]; state.found = true; state.foundAt = performance.now(); this.animateFade(state, shouldFadeIn({ fadeEnabled: state.display.fadeEnabled, hasBeenFound: state.hasBeenFound, lastLostAt: state.lastLostAt, now: state.foundAt })); state.hasBeenFound = true;
    state.video.play().catch(() => undefined);
    if (this.customAudio && ['target-stop', 'target-continue'].includes(this.audio.trigger)) this.customAudio.play().catch(() => undefined);
    this.updateVideoFocus(); this.onFound?.(index, state.target);
  }

  handleLost(index) {
    const state = this.states[index]; state.found = false; state.lastLostAt = performance.now(); state.video.pause(); state.video.currentTime = 0;
    if (this.customAudio && this.audio.trigger === 'target-stop' && !this.states.some((item) => item.found)) this.customAudio.pause();
    if (this.audioFocus === index) this.audioFocus = null; this.updateVideoFocus(); this.onLost?.(index, state.target, this.states.filter((item) => item.found).length);
  }

  updateVideoFocus(camera) {
    if (this.audio.source !== 'video') { this.states.forEach((state) => { state.video.muted = true; }); return; }
    const found = this.states.map((state, index) => ({ state, index })).filter(({ state }) => state.found);
    if (!found.length) { this.audioFocus = null; this.states.forEach((state) => { state.video.muted = true; }); return; }
    if (this.maxTrack > 1 && this.audio.multiPolicy === 'all') { this.states.forEach((state) => { state.video.muted = !state.found; state.video.volume = this.audio.volume; }); return; }
    if (this.audio.multiPolicy === 'handoff' && this.audioFocus !== null && this.states[this.audioFocus]?.found) return;
    let selected = found.sort((left, right) => right.state.foundAt - left.state.foundAt)[0];
    if (this.audio.multiPolicy === 'largest' && camera) {
      const cameraPosition = new THREE.Vector3(); camera.getWorldPosition(cameraPosition);
      selected = found.map((entry) => { const position = new THREE.Vector3(); entry.state.anchor.group.getWorldPosition(position); return { ...entry, distance: position.distanceTo(cameraPosition) }; }).sort((a, b) => a.distance - b.distance)[0];
    }
    this.audioFocus = selected.index; this.states.forEach((state, index) => { state.video.muted = index !== this.audioFocus; state.video.volume = this.audio.volume; });
  }

  animateFade(state, animated) {
    if (state.fadeFrame) cancelAnimationFrame(state.fadeFrame); const uniform = state.material.uniforms.fadeMultiplier;
    if (!animated) { uniform.value = 1; return; } const started = performance.now(); const duration = Math.max(100, state.display.fadeDuration * 1000); uniform.value = 0;
    const tick = (now) => { const progress = Math.min(1, (now - started) / duration); uniform.value = progress * progress * (3 - 2 * progress); if (progress < 1) state.fadeFrame = requestAnimationFrame(tick); }; state.fadeFrame = requestAnimationFrame(tick);
  }

  stop() { if (this.mindar && this.running) this.mindar.stop(); this.dispose(); }
  dispose() {
    this.stopViewportSync?.(); this.stopViewportSync = null;
    this.running = false; if (this.animationFrame) cancelAnimationFrame(this.animationFrame);
    this.states.forEach((state) => { if (state.fadeFrame) cancelAnimationFrame(state.fadeFrame); state.video.pause(); state.video.removeAttribute('src'); state.video.load(); });
    if (this.customAudio) { this.customAudio.pause(); this.customAudio.removeAttribute('src'); this.customAudio.load(); }
    if (this.cameraStream) this.cameraStream.getTracks().forEach((track) => track.stop());
    this.container.replaceChildren(); this.mindar = null;
  }
}
