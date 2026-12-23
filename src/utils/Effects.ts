import * as THREE from "three";

// The decorative ground plane sits at y = 0.1; marks must render just above it.
const SKID_Y = 0.12;

export class SkidMarks {
  mesh: THREE.InstancedMesh;
  next = 0;
  private dummy = new THREE.Object3D();
  private last: (THREE.Vector3 | null)[] = [null, null];

  constructor(scene: THREE.Scene, count = 600) {
    const geometry = new THREE.PlaneGeometry(0.2, 1);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.45,
      depthWrite: false
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.frustumCulled = false;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, this.dummy.matrix);
    scene.add(this.mesh);
  }

  // Draws a segment from each wheel's previous position to its current one.
  add(wheels: THREE.Vector3[]) {
    wheels.forEach((wheel, i) => {
      const prev = this.last[i];
      const current = new THREE.Vector3(wheel.x, SKID_Y, wheel.z);
      if (prev) {
        const length = prev.distanceTo(current);
        if (length > 0.05 && length < 3) {
          this.dummy.position.copy(prev).lerp(current, 0.5);
          this.dummy.rotation.set(
            0,
            Math.atan2(current.x - prev.x, current.z - prev.z),
            0
          );
          this.dummy.scale.set(1, 1, length + 0.05);
          this.dummy.updateMatrix();
          this.mesh.setMatrixAt(this.next, this.dummy.matrix);
          this.next = (this.next + 1) % this.mesh.count;
          this.mesh.instanceMatrix.needsUpdate = true;
        }
      }
      this.last[i] = current;
    });
  }

  stop() {
    this.last = [null, null];
  }
}

type Particle = { life: number; maxLife: number; velocity: THREE.Vector3 };

export class Dust {
  mesh: THREE.InstancedMesh;
  particles: Particle[] = [];
  positions: THREE.Vector3[] = [];
  next = 0;
  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene, count = 80) {
    const material = new THREE.MeshLambertMaterial({
      color: 0x9a9aa0,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    this.mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.25, 0),
      material,
      count
    );
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      this.particles.push({ life: 0, maxLife: 1, velocity: new THREE.Vector3() });
      this.positions.push(new THREE.Vector3());
    }
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, this.dummy.matrix);
    scene.add(this.mesh);
  }

  emit(position: THREE.Vector3) {
    const i = this.next;
    this.next = (this.next + 1) % this.particles.length;
    const particle = this.particles[i];
    particle.maxLife = 0.6 + Math.random() * 0.5;
    particle.life = particle.maxLife;
    particle.velocity.set(
      (Math.random() - 0.5) * 1.5,
      0.8 + Math.random(),
      (Math.random() - 0.5) * 1.5
    );
    this.positions[i].set(position.x, 0.25, position.z);
  }

  update(delta: number) {
    this.particles.forEach((particle, i) => {
      if (particle.life <= 0) return;
      particle.life -= delta;
      const progress = 1 - Math.max(particle.life, 0) / particle.maxLife;
      this.positions[i].addScaledVector(particle.velocity, delta);
      this.dummy.position.copy(this.positions[i]);
      this.dummy.scale.setScalar(
        particle.life <= 0 ? 0 : (0.4 + progress * 1.6) * (1 - progress)
      );
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
