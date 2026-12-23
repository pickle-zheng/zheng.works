import * as THREE from "three";
import { COLLECTIBLE_POSITIONS } from "./portfolioData";

const PICKUP_RADIUS = 2.6;

export class Collectibles {
  group = new THREE.Group();
  items: { mesh: THREE.Mesh; collected: boolean; baseY: number }[] = [];
  material: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.OctahedronGeometry(0.7, 0);
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffd34e,
      emissive: 0xffb800,
      emissiveIntensity: 0.6,
      roughness: 0.3,
      metalness: 0.4,
      flatShading: true
    });
    COLLECTIBLE_POSITIONS.forEach(({ x, z }) => {
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.position.set(x, 1.6, z);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.items.push({ mesh, collected: false, baseY: 1.6 });
    });
    scene.add(this.group);
  }

  get total() {
    return this.items.length;
  }

  get collectedCount() {
    return this.items.filter((item) => item.collected).length;
  }

  setNight(night: boolean) {
    this.material.emissiveIntensity = night ? 2.2 : 0.6;
  }

  // Returns true when a new item was picked up this frame.
  update(elapsed: number, carPosition: THREE.Vector3) {
    let picked = false;
    this.items.forEach((item, i) => {
      if (item.collected) {
        if (item.mesh.scale.x > 0.01) {
          item.mesh.scale.multiplyScalar(0.85);
          item.mesh.position.y += 0.15;
        } else {
          item.mesh.visible = false;
        }
        return;
      }
      item.mesh.rotation.y = elapsed * 1.5 + i;
      item.mesh.position.y = item.baseY + Math.sin(elapsed * 2 + i) * 0.25;
      const dx = item.mesh.position.x - carPosition.x;
      const dz = item.mesh.position.z - carPosition.z;
      if (dx * dx + dz * dz < PICKUP_RADIUS * PICKUP_RADIUS) {
        item.collected = true;
        picked = true;
      }
    });
    return picked;
  }
}
