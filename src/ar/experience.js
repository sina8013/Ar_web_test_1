import * as THREE from 'three';
import { MindARThree } from 'mind-ar/dist/mindar-image-three.prod.js';

const DEFAULT_TARGET_RATIO = 1280 / 996;
const VIDEO_OVERSCAN = 1.045;

export class ARExperience {
  constructor({ container, videoSrc, targetSrc, targetRatio = DEFAULT_TARGET_RATIO, onFound, onLost, onError }) {
    this.container = container;
    this.videoSrc = videoSrc;
    this.targetSrc = targetSrc;
    this.targetRatio = targetRatio;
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

    const { renderer, scene, camera } = this.mindar;
    const anchor = this.mindar.addAnchor(0);
    const texture = new THREE.VideoTexture(this.video);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;

    const geometry = new THREE.PlaneGeometry(VIDEO_OVERSCAN, this.targetRatio * VIDEO_OVERSCAN);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        videoMap: { value: texture },
        texel: { value: new THREE.Vector2(1 / (this.video.videoWidth || 720), 1 / (this.video.videoHeight || 720)) },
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
          color.a *= smoothstep(0.0, 0.055, edge);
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
