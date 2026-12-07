// Place alongside winter-game/main.js. The four GLBs belong in assets/world/.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const templates = new Map();
const files = new Set(['snow_cottage', 'banner_lamp', 'plaza_tree', 'snow_fence']);

export async function makeWinterProp(name) {
  if (!files.has(name)) throw new Error('Unknown winter prop: ' + name);
  if (!templates.has(name)) {
    const url = new URL('./assets/world/' + name + '.glb', import.meta.url);
    templates.set(name, loader.loadAsync(url.href).then(({ scene }) => {
      scene.traverse(node => {
        if (!node.isMesh) return;
        node.castShadow = true;
        node.receiveShadow = true;
      });
      return scene;
    }).catch(error => {
      templates.delete(name);
      throw error;
    }));
  }
  return (await templates.get(name)).clone(true);
}

// Tune the existing renderer/pass/lights. Set during initialization, once.
export function applyWinterNight({ renderer, scene, hemisphere, sun, bloom, cavityPass }) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03;
  if (scene.fog?.isFog) {
    scene.fog.color.setHex(0x887da7);
    scene.fog.near = 38;
    scene.fog.far = 175;
  }
  if (hemisphere) {
    hemisphere.color.setHex(0xc8c6ef);
    hemisphere.groundColor.setHex(0x9a8199);
    hemisphere.intensity = 1.0;
  }
  sun.color.setHex(0xc8d0ff);
  sun.intensity = 1.25;
  if (bloom) {
    bloom.strength = 0.24;
    bloom.radius = 0.36;
    bloom.threshold = 1.0;
  }
  if (cavityPass) cavityPass.enabled = false;
}
