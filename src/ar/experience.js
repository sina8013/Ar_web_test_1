import * as THREE from 'three';
import { MindARThree } from 'mind-ar/dist/mindar-image-three.prod.js';
import { shouldContinueVideoWhenLost, shouldFadeIn } from './media-policy.js';
import { observeARViewport } from './viewport-sync.js';

const DEFAULT_TARGET_RATIO = 1280 / 996;
const DEFAULT_DISPLAY = { opacity: 1, scale: 1.045, feather: 0.055, fadeEnabled: false, fadeDuration: 0.8 };
const DEFAULT_AUDIO = { source: 'video', behavior: 'restart', volume: 1, customUrl: null };

const colorFromHex = (hex) => {
  const value = Number.parseInt(String(hex).replace('#', ''), 16);
  return new THREE.Vector3(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
};

const createVideo = (src, audio) => {
  const video = document.createElement('video');
  video.src = src;
  video.loop = true;
  video.preload = 'auto';
  video.muted = audio.source !== 'video';
  video.volume = audio.volume;
  video.crossOrigin = 'anonymous';
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  return video;
};

const createAudio = (audio) => {
  if (audio.source !== 'custom' || !audio.customUrl) return null;
  const element = document.createElement('audio');
  element.src = audio.customUrl;
  element.loop = true;
  element.preload = 'auto';
  element.volume = audio.volume;
  return element;
};

export class ARExperience {
  constructor({ container, videoSrc, targetSrc, targetRatio = DEFAULT_TARGET_RATIO, display = DEFAULT_DISPLAY, audio = DEFAULT_AUDIO, videoMode = 'simple', chromaKey = '#00ff00', cameraStream = null, onFound, onLost, onError }) {
    this.container = container;
    this.targetSrc = targetSrc;
    this.targetRatio = targetRatio;
    this.display = { ...DEFAULT_DISPLAY, ...display };
    this.audio = { ...DEFAULT_AUDIO, ...audio };
    this.videoMode = videoMode;
    this.chromaKey = chromaKey;
    this.cameraStream = cameraStream;
    this.onFound = onFound;
    this.onLost = onLost;
    this.onError = onError;
    this.video = createVideo(videoSrc, this.audio);
    this.customAudio = createAudio(this.audio);
    this.running = false;
    this.animationFrame = null;
    this.fadeFrame = null;
    this.hasBeenFound = false;
    this.lastLostAt = null;
  }

  unlockMedia() {
    [this.video, this.customAudio].filter(Boolean).forEach((media) => {
      const promise = media.play();
      if (promise?.then) promise.then(() => {
        media.pause();
        media.currentTime = 0;
      }).catch(() => undefined);
    });
  }

  async start() {
    if (this.running) return;
    this.mindar = new MindARThree({
      container: this.container,
      imageTargetSrc: this.targetSrc,
      maxTrack: 1,
      uiLoading: 'no', uiScanning: 'no', uiError: 'no',
      warmupTolerance: 3, missTolerance: 8,
      filterMinCF: 0.0005, filterBeta: 0.002,
    });
    if (this.cameraStream?.active) {
      this.mindar._startVideo = () => new Promise((resolve) => {
        const cameraVideo = document.createElement('video');
        cameraVideo.autoplay = true;
        cameraVideo.muted = true;
        cameraVideo.setAttribute('playsinline', '');
        cameraVideo.style.cssText = 'position:absolute;top:0;left:0;z-index:-2';
        cameraVideo.srcObject = this.cameraStream;
        this.mindar.video = cameraVideo;
        this.container.appendChild(cameraVideo);
        const ready = () => {
          cameraVideo.width = cameraVideo.videoWidth;
          cameraVideo.height = cameraVideo.videoHeight;
          resolve();
        };
        if (cameraVideo.readyState >= 1) ready();
        else cameraVideo.addEventListener('loadedmetadata', ready, { once: true });
        cameraVideo.play().catch(() => undefined);
      });
    }

    const { renderer, scene, camera } = this.mindar;
    const anchor = this.mindar.addAnchor(0);
    this.anchor = anchor;
    const texture = new THREE.VideoTexture(this.video);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const geometry = new THREE.PlaneGeometry(this.display.scale, this.targetRatio * this.display.scale);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        videoMap: { value: texture },
        texel: { value: new THREE.Vector2(1 / (this.video.videoWidth || 720), 1 / (this.video.videoHeight || 720)) },
        videoOpacity: { value: this.display.opacity },
        fadeMultiplier: { value: 1 },
        edgeFeather: { value: this.display.feather },
        useChroma: { value: this.videoMode === 'chroma' ? 1 : 0 },
        chromaColor: { value: colorFromHex(this.chromaKey) },
      },
      vertexShader: `varying vec2 videoUv; void main(){ videoUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        uniform sampler2D videoMap; uniform vec2 texel; uniform float videoOpacity;
        uniform float fadeMultiplier; uniform float edgeFeather; uniform float useChroma;
        uniform vec3 chromaColor; varying vec2 videoUv;
        void main() {
          float edge=min(min(videoUv.x,1.0-videoUv.x),min(videoUv.y,1.0-videoUv.y));
          float blurStrength=1.0-smoothstep(0.015,0.12,edge);
          vec2 spread=texel*mix(0.5,7.0,blurStrength);
          vec4 color=texture2D(videoMap,videoUv)*0.28;
          color+=texture2D(videoMap,videoUv+vec2(spread.x,0.0))*0.12;
          color+=texture2D(videoMap,videoUv-vec2(spread.x,0.0))*0.12;
          color+=texture2D(videoMap,videoUv+vec2(0.0,spread.y))*0.12;
          color+=texture2D(videoMap,videoUv-vec2(0.0,spread.y))*0.12;
          color+=texture2D(videoMap,videoUv+spread)*0.06;
          color+=texture2D(videoMap,videoUv-spread)*0.06;
          color+=texture2D(videoMap,videoUv+vec2(spread.x,-spread.y))*0.06;
          color+=texture2D(videoMap,videoUv+vec2(-spread.x,spread.y))*0.06;
          float featherAlpha=edgeFeather<0.001?1.0:smoothstep(0.0,edgeFeather,edge);
          float chromaAlpha=mix(1.0,smoothstep(0.08,0.28,distance(color.rgb,chromaColor)),useChroma);
          color.a*=featherAlpha*videoOpacity*fadeMultiplier*chromaAlpha;
          gl_FragColor=color;
        }`,
      side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
    });
    this.material = material;
    const plane = new THREE.Mesh(geometry, material);
    plane.position.z = 0.003;
    anchor.group.add(plane);
    anchor.onTargetFound = () => this.handleFound();
    anchor.onTargetLost = () => this.handleLost();

    try {
      await this.mindar.start();
      this.running = true;
      this.stopViewportSync = observeARViewport(this.mindar);
      const render = () => {
        this.animationFrame = requestAnimationFrame(render);
        renderer.render(scene, camera);
      };
      render();
    } catch (error) {
      this.dispose();
      this.onError?.(error);
      throw error;
    }
  }

  handleFound() {
    this.animateFade(shouldFadeIn({ fadeEnabled: this.display.fadeEnabled, hasBeenFound: this.hasBeenFound, lastLostAt: this.lastLostAt, now: performance.now() }));
    this.hasBeenFound = true;
    this.video.play().catch(() => undefined);
    if (this.customAudio) this.customAudio.play().catch(() => undefined);
    this.onFound?.();
  }

  handleLost() {
    this.lastLostAt = performance.now();
    if (this.audio.behavior === 'restart') {
      this.video.pause();
      this.video.currentTime = 0;
      if (this.customAudio) {
        this.customAudio.pause();
        this.customAudio.currentTime = 0;
      }
    } else if (!shouldContinueVideoWhenLost(this.audio)) this.video.pause();
    this.onLost?.();
  }

  animateFade(animated) {
    if (!this.material) return;
    if (this.fadeFrame) cancelAnimationFrame(this.fadeFrame);
    const uniform = this.material.uniforms.fadeMultiplier;
    if (!animated) { uniform.value = 1; return; }
    const started = performance.now();
    const duration = Math.max(100, this.display.fadeDuration * 1000);
    uniform.value = 0;
    const tick = (now) => {
      const progress = Math.min(1, (now - started) / duration);
      uniform.value = progress * progress * (3 - 2 * progress);
      if (progress < 1) this.fadeFrame = requestAnimationFrame(tick);
    };
    this.fadeFrame = requestAnimationFrame(tick);
  }

  stop() {
    if (this.mindar && this.running) this.mindar.stop();
    this.dispose();
  }

  dispose() {
    this.stopViewportSync?.();
    this.stopViewportSync = null;
    this.running = false;
    if (this.animationFrame) cancelAnimationFrame(this.animationFrame);
    if (this.fadeFrame) cancelAnimationFrame(this.fadeFrame);
    [this.video, this.customAudio].filter(Boolean).forEach((media) => {
      media.pause();
      media.removeAttribute('src');
      media.load();
    });
    if (this.cameraStream) this.cameraStream.getTracks().forEach((track) => track.stop());
    this.animationFrame = null;
    this.fadeFrame = null;
    this.container.replaceChildren();
    this.mindar = null;
  }
}
