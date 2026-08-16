import * as THREE from 'three';
import { MindARThree } from 'mind-ar/dist/mindar-image-three.prod.js';

const DEFAULT_TARGET_RATIO = 1280 / 996;
const DEFAULT_DISPLAY = { opacity: 1, scale: 1.045, feather: 0.055 };
const colorFromHex = (hex) => {
  const value = Number.parseInt(String(hex).replace('#', ''), 16);
  return new THREE.Vector3(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
};

export class ARExperience {
  constructor({ container, videoSrc, targetSrc, targetRatio = DEFAULT_TARGET_RATIO, display = DEFAULT_DISPLAY, videoMode = 'simple', chromaKey = '#00ff00', cameraStream = null, onFound, onLost, onError }) {
    this.container = container;
    this.videoSrc = videoSrc;
    this.targetSrc = targetSrc;
    this.targetRatio = targetRatio;
    this.display = { ...DEFAULT_DISPLAY, ...display };
    this.videoMode = videoMode;
    this.chromaKey = chromaKey;
    this.cameraStream = cameraStream;
    this.onFound = onFound;
    this.onLost = onLost;
    this.onError = onError;
    this.running = false;
    this.animationFrame = null;
  }

  async start() {
    if (this.running) return;

    this.video = document.createElement('video');
    Object.assign(this.video, { src: this.videoSrc, muted: true, loop: true, preload: 'auto' });
    this.video.setAttribute('playsinline', '');
    this.video.setAttribute('webkit-playsinline', '');
    this.video.crossOrigin = 'anonymous';
    await this.video.play().catch(() => undefined);
    this.video.pause();

    this.mindar = new MindARThree({
      container: this.container,
      imageTargetSrc: this.targetSrc,
      maxTrack: 1,
      uiLoading: 'no',
      uiScanning: 'no',
      uiError: 'no',
      warmupTolerance: 3,
      missTolerance: 8,
      filterMinCF: 0.0005,
      filterBeta: 0.002,
    });
    if (this.cameraStream?.active) {
      this.mindar._startVideo = () => new Promise((resolve) => {
        const cameraVideo = document.createElement('video');
        cameraVideo.setAttribute('autoplay', '');
        cameraVideo.setAttribute('muted', '');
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
        edgeFeather: { value: this.display.feather },
        useChroma: { value: this.videoMode === 'chroma' ? 1 : 0 },
        chromaColor: { value: colorFromHex(this.chromaKey) },
      },
      vertexShader: `
        varying vec2 videoUv;
        void main() {
          videoUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D videoMap;
        uniform vec2 texel;
        uniform float videoOpacity;
        uniform float edgeFeather;
        uniform float useChroma;
        uniform vec3 chromaColor;
        varying vec2 videoUv;

        void main() {
          vec2 uv = videoUv;

          float edge = min(min(videoUv.x, 1.0 - videoUv.x), min(videoUv.y, 1.0 - videoUv.y));
          float blurStrength = 1.0 - smoothstep(0.015, 0.12, edge);
          vec2 spread = texel * mix(0.5, 7.0, blurStrength);

          vec4 color = texture2D(videoMap, uv) * 0.28;
          color += texture2D(videoMap, uv + vec2(spread.x, 0.0)) * 0.12;
          color += texture2D(videoMap, uv - vec2(spread.x, 0.0)) * 0.12;
          color += texture2D(videoMap, uv + vec2(0.0, spread.y)) * 0.12;
          color += texture2D(videoMap, uv - vec2(0.0, spread.y)) * 0.12;
          color += texture2D(videoMap, uv + spread) * 0.06;
          color += texture2D(videoMap, uv - spread) * 0.06;
          color += texture2D(videoMap, uv + vec2(spread.x, -spread.y)) * 0.06;
          color += texture2D(videoMap, uv + vec2(-spread.x, spread.y)) * 0.06;

          // A wide feather hides the hard rectangular seam against the real card.
          float featherAlpha = edgeFeather < 0.001 ? 1.0 : smoothstep(0.0, edgeFeather, edge);
          float chromaDistance = distance(color.rgb, chromaColor);
          float chromaAlpha = mix(1.0, smoothstep(0.08, 0.28, chromaDistance), useChroma);
          color.a *= featherAlpha * videoOpacity * chromaAlpha;
          gl_FragColor = color;
        }
      `,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const videoPlane = new THREE.Mesh(geometry, material);
    videoPlane.position.z = 0.003;
    anchor.group.add(videoPlane);

    anchor.onTargetFound = async () => {
      this.onFound?.();
      try {
        await this.video.play();
      } catch {
        // The initial start gesture unlocks autoplay on current mobile browsers.
      }
    };
    anchor.onTargetLost = () => {
      this.video.pause();
      this.onLost?.();
    };

    try {
      await this.mindar.start();
      this.running = true;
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

  stop() {
    if (this.mindar && this.running) this.mindar.stop();
    this.dispose();
  }

  async unlockPlayback() {
    if (!this.video) return;
    try {
      await this.video.play();
      if (!this.anchor?.visible) setTimeout(() => {
        if (!this.anchor?.visible) this.video.pause();
      }, 80);
    } catch { /* The video remains muted and will retry when the target is found. */ }
  }

  dispose() {
    this.running = false;
    if (this.animationFrame) cancelAnimationFrame(this.animationFrame);
    this.animationFrame = null;
    if (this.video) {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
    }
    this.container.replaceChildren();
    this.mindar = null;
  }
}
