import * as THREE from "three";
import * as CANNON from "cannon-es";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";

export type CarType = "pickup" | "sedan" | "jeep" | "supercar";

export const CAR_TYPES: CarType[] = ["pickup", "sedan", "jeep", "supercar"];

type CarSpec = {
  color: number;
  mass: number;
  bodyHeight: number;
  wheelHeight: number;
  bodyOffset: number;
  maxVelocity: number;
  turning: number;
};

export const CAR_SPECS: Record<CarType, CarSpec> = {
  pickup: {
    color: 0xffbd00,
    mass: 700,
    bodyHeight: 0.4,
    wheelHeight: -0.5,
    bodyOffset: -0.2,
    maxVelocity: 95,
    turning: 0.25
  },
  sedan: {
    color: 0xfefefe,
    mass: 500,
    bodyHeight: 0.3,
    wheelHeight: -0.4,
    bodyOffset: -0.2,
    maxVelocity: 120,
    turning: 0.2
  },
  jeep: {
    color: 0x68cbf8,
    mass: 800,
    bodyHeight: 0.5,
    wheelHeight: -0.6,
    bodyOffset: -0.35,
    maxVelocity: 80,
    turning: 0.35
  },
  supercar: {
    color: 0xe11d2e,
    mass: 420,
    bodyHeight: 0.25,
    wheelHeight: -0.35,
    bodyOffset: -0.18,
    maxVelocity: 165,
    turning: 0.12
  }
};

const WHEEL_OFFSETS = {
  LF: { x: -0.5, z: -0.6 },
  RF: { x: 0.5, z: -0.6 },
  LB: { x: -0.5, z: 0.6 },
  RB: { x: 0.5, z: 0.6 }
} as const;
type WheelId = keyof typeof WHEEL_OFFSETS;
const WHEEL_ORDER: WheelId[] = ["LF", "RF", "LB", "RB"];

// RaycastVehicle rally setup. The world uses gravity -50 (5x Earth), so
// suspension stiffness is scaled up compared to cannon-es demo values.
const WHEEL_RADIUS = 0.22;
const SUSP_REST_LENGTH = 0.32;
const SUSP_STIFFNESS = 140;
const SUSP_TRAVEL = 0.2;
const MAX_STEER_ANGLE = 0.55; // radians at full lock, low speed
const FRONT_FRICTION_SLIP = 1.9; // lateral grip: front bites, pulls through corners
const REAR_FRICTION_SLIP = 1.15; // rear breaks loose first -> rally oversteer
const ROLL_INFLUENCE = 0.07; // low = composure; higher = more body roll / tip

const UP = new THREE.Vector3(0, 1, 0);

const TAILLIGHT_CONFIG: Record<
  Exclude<CarType, "supercar">,
  { x: number; y: number; z: number; w: number; h: number }
> = {
  pickup: { x: 0.45, y: 0.08, z: 1.07, w: 0.16, h: 0.13 },
  sedan: { x: 0.39, y: 0.08, z: 1.08, w: 0.22, h: 0.09 },
  jeep: { x: 0.47, y: 0.08, z: 1.15, w: 0.16, h: 0.14 }
};

const createTaillights = (
  carType: Exclude<CarType, "supercar">,
  lensMat: THREE.MeshBasicMaterial
) => {
  const { x, y, z, w, h } = TAILLIGHT_CONFIG[carType];
  const group = new THREE.Group();
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.6
  });
  for (const side of [-1, 1]) {
    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.03, h + 0.03, 0.05),
      bezelMat
    );
    bezel.position.set(side * x, y, z);
    group.add(bezel);

    const lens = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), lensMat);
    lens.name = "taillight";
    lens.position.set(side * x, y, z + 0.015);
    group.add(lens);
  }
  return group;
};
const CANNON_UP = new CANNON.Vec3(0, 1, 0);
const _localUp = new CANNON.Vec3();
const _rightingTorque = new CANNON.Vec3();
const _carForward = new THREE.Vector3();
const _cannonFwd = new CANNON.Vec3();
const _velAtPoint = new CANNON.Vec3();

// Loaded OBJ templates are shared between every Car of the same type, so their
// geometry is flagged and must never be disposed with an individual car.
const modelCache = new Map<string, Promise<THREE.Group>>();
const loadModel = (carType: string, manager: THREE.LoadingManager) => {
  let model = modelCache.get(carType);
  if (!model) {
    model = new OBJLoader(manager).loadAsync(`/models/${carType}.obj`);
    model.catch(() => modelCache.delete(carType));
    modelCache.set(carType, model);
  }
  return model;
};

export class Car {
  car: THREE.Group;
  carType: CarType;
  spec: CarSpec;
  scene: THREE.Scene;
  world: CANNON.World;
  carBody: CANNON.Body;
  wheelMeshes: Record<WheelId, THREE.Mesh>;
  vehicle: CANNON.RaycastVehicle;
  rideY: number;
  headlights: THREE.SpotLight[] = [];
  taillightMaterials: THREE.MeshBasicMaterial[] = [];
  brakeLights: THREE.SpotLight[] = [];
  isNight = false;
  rearLightMode: "off" | "brake" | "reverse" = "off";
  glowMaterials: THREE.MeshBasicMaterial[] = [];
  disposed = false;

  constructor(
    scene: THREE.Scene,
    world: CANNON.World,
    carType: CarType,
    loaderManager: THREE.LoadingManager,
    position: THREE.Vector3,
    yaw = 0
  ) {
    this.scene = scene;
    this.world = world;
    this.carType = carType;
    this.spec = CAR_SPECS[carType];
    const { color, mass, bodyHeight, wheelHeight, bodyOffset } = this.spec;
    // Chassis height when the suspension settles at equilibrium length.
    this.rideY = 0.31 - wheelHeight;

    const rotation = new THREE.Quaternion().setFromAxisAngle(UP, yaw);

    this.car = new THREE.Group();
    this.car.position.set(position.x, this.rideY, position.z);
    this.car.quaternion.copy(rotation);

    if (carType === "supercar") {
      const supercar = Car.createSupercarMesh(color);
      supercar.traverse((child) => {
        if (
          child instanceof THREE.Mesh &&
          child.name === "taillight" &&
          child.material instanceof THREE.MeshBasicMaterial
        ) {
          this.taillightMaterials.push(child.material);
        }
      });
      supercar.position.y = bodyOffset;
      supercar.add(this.createInterior());
      this.car.add(supercar);
    } else {
      loadModel(carType, loaderManager).then((template) => {
        if (this.disposed) return;
        const obj = template.clone();
        obj.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          child.userData.shared = true;
          child.receiveShadow = true;
          child.castShadow = true;
          const name = child.name;
          if (name.includes("body"))
            child.material = new THREE.MeshPhysicalMaterial({
              metalness: 0,
              roughness: 1,
              reflectivity: 0.2,
              color
            });
          if (name.includes("wheel"))
            child.material = new THREE.MeshLambertMaterial({ color: 0x000000 });
          if (name.includes("headlight")) {
            const glow = new THREE.MeshBasicMaterial({ color: 0xfafd0f });
            this.glowMaterials.push(glow);
            child.material = glow;
          }
          if (name.includes("taillight")) {
            const glow = new THREE.MeshBasicMaterial({ color: 0x660808 });
            this.glowMaterials.push(glow);
            this.taillightMaterials.push(glow);
            child.material = glow;
          }
          if (name.includes("bumper"))
            child.material = new THREE.MeshStandardMaterial({
              color: 0xffffff
            });
          if (name.includes("window"))
            child.material = new THREE.MeshPhysicalMaterial({
              metalness: 0,
              roughness: 0.1,
              transmission: 1,
              reflectivity: 0.5,
              clearcoat: 0.2,
              clearcoatRoughness: 0.1,
              color: 0xffffff
            });
        });
        obj.position.y = bodyOffset;
        obj.add(this.createInterior());
        const lensMat = new THREE.MeshBasicMaterial({ color: 0x550808 });
        this.taillightMaterials.push(lensMat);
        obj.add(createTaillights(carType, lensMat));
        this.car.add(obj);
        this.syncTaillights();
      });
    }

    for (const side of [-0.5, 0.5]) {
      const headlight = new THREE.SpotLight(0xffffff, 10, 45);
      const target = new THREE.Object3D();
      target.position.set(side, -0.3, -100);
      headlight.position.set(side, -0.2, -0.5);
      headlight.target = target;
      headlight.angle = side < 0 ? Math.PI / 5 : Math.PI / 6;
      headlight.decay = 1;
      headlight.penumbra = 0.5;
      this.car.add(headlight);
      this.car.add(target);
      this.headlights.push(headlight);
    }

    // Rear brake/reverse lights: one spotlight per taillight lens, mounted
    // at the lens and aimed backward onto the road. Aiming outward (rather
    // than a point light behind the bumper) keeps the glow from shining
    // through the bodywork into the cabin.
    const tailX = carType === "supercar" ? 0.42 : TAILLIGHT_CONFIG[carType].x;
    const tailZ = carType === "supercar" ? 1.12 : TAILLIGHT_CONFIG[carType].z;
    const tailY =
      (carType === "supercar" ? 0.12 : TAILLIGHT_CONFIG[carType].y) +
      bodyOffset;
    for (const side of [-1, 1]) {
      const spot = new THREE.SpotLight(0xff1a1a, 0, 13, 0.62, 0.65, 1.3);
      spot.position.set(side * tailX, tailY, tailZ + 0.05);
      const target = new THREE.Object3D();
      target.position.set(side * tailX * 1.3, tailY - 0.9, tailZ + 4.5);
      spot.target = target;
      this.car.add(spot);
      this.car.add(target);
      this.brakeLights.push(spot);
    }
    this.syncTaillights();

    this.scene.add(this.car);

    this.carBody = new CANNON.Body({
      mass,
      angularDamping: 0.12,
      linearDamping: 0.04
    });
    this.carBody.addShape(new CANNON.Box(new CANNON.Vec3(0.6, bodyHeight, 1)));
    this.carBody.position.set(position.x, this.rideY, position.z);
    this.carBody.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);

    const wheelMeshMaterial = new THREE.MeshLambertMaterial({
      color: 0x000000
    });
    const makeWheelMesh = (id: WheelId) => {
      const front = id === "LF" || id === "RF";
      const geometry = new THREE.CylinderGeometry(
        WHEEL_RADIUS,
        WHEEL_RADIUS,
        front ? 0.2 : 0.25,
        20
      );
      geometry.rotateZ(Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, wheelMeshMaterial);
      mesh.castShadow = true;
      const offset = WHEEL_OFFSETS[id];
      mesh.position
        .set(offset.x, wheelHeight, offset.z)
        .applyQuaternion(rotation)
        .add(new THREE.Vector3(position.x, this.rideY, position.z));
      mesh.quaternion.copy(rotation);
      this.scene.add(mesh);
      return mesh;
    };
    this.wheelMeshes = {
      LF: makeWheelMesh("LF"),
      RF: makeWheelMesh("RF"),
      LB: makeWheelMesh("LB"),
      RB: makeWheelMesh("RB")
    };

    // Rally vehicle: sprung wheels via raycasts, AWD, split frictionSlip so
    // the front axle pulls through corners while the rear steps out.
    // Chassis frame matches the visual mesh (forward = local -Z); cannon-es
    // derives its friction-forward from right x up, which is also -Z here.
    this.vehicle = new CANNON.RaycastVehicle({
      chassisBody: this.carBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2
    });
    WHEEL_ORDER.forEach((id) => {
      const front = id === "LF" || id === "RF";
      const offset = WHEEL_OFFSETS[id];
      this.vehicle.addWheel({
        radius: WHEEL_RADIUS,
        directionLocal: new CANNON.Vec3(0, -1, 0),
        axleLocal: new CANNON.Vec3(-1, 0, 0),
        // Mount above the resting wheel centre so ride height and stance
        // match the old hinge setup; suspension compresses from here.
        chassisConnectionPointLocal: new CANNON.Vec3(
          offset.x,
          wheelHeight + 0.22,
          offset.z
        ),
        suspensionStiffness: SUSP_STIFFNESS,
        suspensionRestLength: SUSP_REST_LENGTH,
        maxSuspensionTravel: SUSP_TRAVEL,
        frictionSlip: front ? FRONT_FRICTION_SLIP : REAR_FRICTION_SLIP,
        dampingRelaxation: 2.8,
        dampingCompression: 5,
        rollInfluence: ROLL_INFLUENCE,
        maxSuspensionForce: 100000,
        isFrontWheel: front
      });
    });
    this.vehicle.addToWorld(this.world);
  }

  drive(motorSpeed: number, steer: number, handbrake = false, powerDrift = false) {
    const wheels = this.vehicle.wheelInfos;

    // Current forward speed (mesh-forward is local -Z), used for both the
    // speed-sensitive steering lock and the engine speed controller below.
    _cannonFwd.set(0, 0, -1);
    this.carBody.vectorToWorldFrame(_cannonFwd, _cannonFwd);
    const fwdSpeed = this.carBody.velocity.dot(_cannonFwd);

    // Steering: our steer is +right; cannon-es steering values are +left.
    // Full lock is only for low speed — tapering it at speed prevents the
    // instant spin-outs a rally car avoids with alignment and tire limits.
    const steerNorm = THREE.MathUtils.clamp(steer / this.spec.turning, -1, 1);
    const topSpeed = this.spec.maxVelocity * WHEEL_RADIUS;
    const speedRatio = THREE.MathUtils.clamp(Math.abs(fwdSpeed) / topSpeed, 0, 1);
    const steerAngle = -steerNorm * MAX_STEER_ANGLE * (1 - speedRatio * 0.78);
    this.vehicle.setSteeringValue(steerAngle, 0);
    this.vehicle.setSteeringValue(steerAngle, 1);

    // Per-axle grip. Handbrake/power drift slash rear grip so the back end
    // steps out; the front axle keeps biting to pull the car around. If the
    // car is already rotating very fast, rear grip comes back so the slide
    // stays a drift instead of becoming a spin.
    const yawVelNow = this.carBody.angularVelocity.y;
    const spinningFast = Math.abs(yawVelNow) > 1.7;
    const frontSlip = powerDrift ? 2.1 : FRONT_FRICTION_SLIP;
    const rearSlip = handbrake
      ? 0.22
      : powerDrift && !spinningFast
        ? 0.5
        : REAR_FRICTION_SLIP;
    wheels[0].frictionSlip = frontSlip;
    wheels[1].frictionSlip = frontSlip;
    wheels[2].frictionSlip = rearSlip;
    wheels[3].frictionSlip = rearSlip;

    if (handbrake) {
      // Lock the rear wheels: no engine force, strong brake impulse.
      WHEEL_ORDER.forEach((_, i) => {
        this.vehicle.applyEngineForce(0, i);
        this.vehicle.setBrake(i >= 2 ? 90 : 0, i);
      });
    } else {
      // AWD engine force with a simple speed controller: motorSpeed is in
      // rad/s-equivalent units, so the target road speed is motorSpeed * r.
      const desiredSpeed = motorSpeed * WHEEL_RADIUS * (powerDrift ? 1.25 : 1);
      const accel = THREE.MathUtils.clamp(
        (desiredSpeed - fwdSpeed) * 1.1,
        -20,
        20
      );
      const totalForce = this.carBody.mass * accel;
      const frontEach = totalForce * 0.2; // 40% front / 60% rear (AWD rally split)
      const rearEach = totalForce * 0.3 * (powerDrift ? 1.4 : 1);
      this.vehicle.applyEngineForce(frontEach, 0);
      this.vehicle.applyEngineForce(frontEach, 1);
      this.vehicle.applyEngineForce(rearEach, 2);
      this.vehicle.applyEngineForce(rearEach, 3);
      WHEEL_ORDER.forEach((_, i) => this.vehicle.setBrake(0, i));
    }

    // Handbrake and power drift also yaw the tail out when steering at speed.
    // Counter-steering applies opposite torque, which catches the tail and
    // lets you hold the drift angle.
    if ((handbrake || powerDrift) && Math.abs(steer) > 0.01) {
      const speed = this.speed;
      if (speed > 3) {
        const kick = powerDrift && !handbrake ? 0.1 : 0.45;
        // Full kick to initiate rotation; much gentler when counter-steering
        // against the current rotation so the assist catches instead of
        // spinning the car the other way, and off entirely once the car is
        // already rotating fast so sustained lock can't spin it out.
        const catching = -steer * yawVelNow < 0;
        const capped = !catching && Math.abs(yawVelNow) > 1.8;
        const factor = capped ? 0 : catching ? 0.3 : 1;
        this.carBody.torque.y -=
          steer * Math.min(speed, 25) * this.carBody.mass * kick * factor;
      }
    }
  }

  teleport(position: THREE.Vector3, yaw: number) {
    const rotation = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    // Previous/interpolated state must match too, or the mesh lerps across the map.
    const place = (body: CANNON.Body, p: THREE.Vector3) => {
      body.position.set(p.x, p.y, p.z);
      body.previousPosition.copy(body.position);
      body.interpolatedPosition.copy(body.position);
      body.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      body.previousQuaternion.copy(body.quaternion);
      body.interpolatedQuaternion.copy(body.quaternion);
      body.velocity.setZero();
      body.angularVelocity.setZero();
      body.wakeUp();
    };
    place(
      this.carBody,
      new THREE.Vector3(position.x, this.rideY, position.z)
    );
    this.vehicle.wheelInfos.forEach((wheel) => {
      wheel.rotation = 0;
      wheel.deltaRotation = 0;
      wheel.steering = 0;
    });
    this.drive(0, 0);
    this.update();
  }

  get speed() {
    return this.carBody.velocity.length();
  }

  // Drives the engine/gearbox sound: rear wheels' rolling speed divided by
  // wheel radius, in the same rad/s-equivalent units the gearbox expects.
  // Positive = rolling forward (local -Z).
  get wheelSpeed() {
    _carForward.set(0, 0, -1).applyQuaternion(this.car.quaternion);
    const rolling = (index: number) => {
      const wheel = this.vehicle.wheelInfos[index];
      this.carBody.getVelocityAtWorldPoint(
        wheel.chassisConnectionPointWorld,
        _velAtPoint
      );
      const forwardVel =
        _velAtPoint.x * _carForward.x +
        _velAtPoint.y * _carForward.y +
        _velAtPoint.z * _carForward.z;
      return forwardVel / WHEEL_RADIUS;
    };
    return (rolling(2) + rolling(3)) / 2;
  }

  setNight(night: boolean) {
    this.isNight = night;
    // Toggling visibility would change the light count and recompile every material.
    this.headlights.forEach((light) => {
      light.intensity = night ? 18 : 10;
    });
    this.syncTaillights();
  }

  setRearLights(mode: "off" | "brake" | "reverse") {
    if (mode === this.rearLightMode) return;
    this.rearLightMode = mode;
    this.syncTaillights();
  }

  private syncTaillights() {
    const reversing = this.rearLightMode === "reverse";
    const braking = this.rearLightMode === "brake";
    const lensColor = reversing
      ? 0xf8fafc
      : braking
        ? 0xff2222
        : this.isNight
          ? 0xcc1111
          : 0x550808;
    this.taillightMaterials.forEach((mat) => mat.color.setHex(lensColor));
    const intensity = reversing
      ? this.isNight
        ? 20
        : 9
      : braking
        ? this.isNight
          ? 26
          : 11
        : this.isNight
          ? 3
          : 0;
    this.brakeLights.forEach((light) => {
      light.color.setHex(reversing ? 0xf8fafc : 0xff1a1a);
      light.intensity = intensity;
    });
  }

  update() {
    // Anti-roll stabilizer: gently torques the chassis back upright when leaning.
    this.carBody.quaternion.vmult(CANNON_UP, _localUp);
    _localUp.cross(CANNON_UP, _rightingTorque);
    const strength = this.carBody.mass * 38;
    this.carBody.torque.x += _rightingTorque.x * strength;
    this.carBody.torque.z += _rightingTorque.z * strength;

    const { interpolatedPosition: p, interpolatedQuaternion: q } = this.carBody;
    this.car.position.set(p.x, p.y, p.z);
    this.car.quaternion.set(q.x, q.y, q.z, q.w);
    // Refresh wheel transforms from the current chassis pose (the vehicle's
    // pre-step update leaves them one step stale), then copy to the meshes
    // so suspension compression and steering are visible.
    WHEEL_ORDER.forEach((id, i) => {
      this.vehicle.updateWheelTransform(i);
      const wt = this.vehicle.getWheelTransformWorld(i);
      const mesh = this.wheelMeshes[id];
      mesh.position.set(wt.position.x, wt.position.y, wt.position.z);
      mesh.quaternion.set(wt.quaternion.x, wt.quaternion.y, wt.quaternion.z, wt.quaternion.w);
    });
  }

  dispose() {
    this.disposed = true;
    this.scene.remove(this.car);
    Object.values(this.wheelMeshes).forEach((mesh) => this.scene.remove(mesh));
    this.vehicle.removeFromWorld(this.world);
    disposeObject(this.car);
    Object.values(this.wheelMeshes).forEach(disposeObject);
  }

  static createSupercarMesh(bodyColor: number) {
    const group = new THREE.Group();

    const paintMat = new THREE.MeshPhysicalMaterial({
      color: bodyColor,
      metalness: 0.35,
      roughness: 0.2,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0x16161a,
      roughness: 0.45,
      metalness: 0.25
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      metalness: 0,
      roughness: 0.08,
      transmission: 0.85,
      transparent: true,
      opacity: 0.45,
      clearcoat: 0.4,
      color: 0xdbeafe
    });
    const headlightMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const taillightMat = new THREE.MeshBasicMaterial({ color: 0xff1e27 });
    const exhaustMat = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      metalness: 0.8,
      roughness: 0.2
    });

    const addPart = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0
    ) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };

    // Low-slung main chassis
    addPart(new THREE.BoxGeometry(1.24, 0.26, 2.22), paintMat, 0, 0.0, 0.02);

    // Sculpted sloped nose
    addPart(
      new THREE.BoxGeometry(1.18, 0.16, 0.72),
      paintMat,
      0,
      0.07,
      -0.76,
      0.16
    );

    // Front splitter & side skirts (carbon)
    addPart(new THREE.BoxGeometry(1.28, 0.05, 0.3), carbonMat, 0, -0.13, -1.04);
    addPart(new THREE.BoxGeometry(0.06, 0.06, 1.5), carbonMat, -0.63, -0.12, 0);
    addPart(new THREE.BoxGeometry(0.06, 0.06, 1.5), carbonMat, 0.63, -0.12, 0);

    // Side air intakes
    addPart(new THREE.BoxGeometry(0.08, 0.16, 0.5), carbonMat, -0.61, 0.02, 0.25);
    addPart(new THREE.BoxGeometry(0.08, 0.16, 0.5), carbonMat, 0.61, 0.02, 0.25);

    // Rear engine deck & louvres
    addPart(new THREE.BoxGeometry(1.18, 0.14, 0.78), paintMat, 0, 0.17, 0.72);
    for (let i = 0; i < 3; i++) {
      addPart(
        new THREE.BoxGeometry(0.68, 0.03, 0.11),
        carbonMat,
        0,
        0.245,
        0.5 + i * 0.18,
        -0.15
      );
    }

    // Cabin roof
    addPart(new THREE.BoxGeometry(0.86, 0.06, 0.66), paintMat, 0, 0.45, -0.02);
    // Windshield
    addPart(
      new THREE.BoxGeometry(0.88, 0.03, 0.48),
      glassMat,
      0,
      0.32,
      -0.46,
      0.58
    );
    // Side windows
    addPart(new THREE.BoxGeometry(0.03, 0.24, 0.74), glassMat, -0.46, 0.31, -0.05);
    addPart(new THREE.BoxGeometry(0.03, 0.24, 0.74), glassMat, 0.46, 0.31, -0.05);
    // Rear cabin glass
    addPart(
      new THREE.BoxGeometry(0.84, 0.03, 0.34),
      glassMat,
      0,
      0.36,
      0.36,
      -0.52
    );

    // Rear wing / spoiler
    addPart(new THREE.BoxGeometry(1.26, 0.04, 0.22), carbonMat, 0, 0.44, 0.96, 0.08);
    addPart(new THREE.BoxGeometry(0.04, 0.14, 0.24), paintMat, -0.63, 0.43, 0.96);
    addPart(new THREE.BoxGeometry(0.04, 0.14, 0.24), paintMat, 0.63, 0.43, 0.96);
    addPart(new THREE.BoxGeometry(0.05, 0.22, 0.12), carbonMat, -0.34, 0.33, 0.95);
    addPart(new THREE.BoxGeometry(0.05, 0.22, 0.12), carbonMat, 0.34, 0.33, 0.95);

    // Sharp LED headlights
    addPart(new THREE.BoxGeometry(0.28, 0.05, 0.08), headlightMat, -0.42, 0.05, -1.08, 0, 0.12);
    addPart(new THREE.BoxGeometry(0.28, 0.05, 0.08), headlightMat, 0.42, 0.05, -1.08, 0, -0.12);

    // Full-width LED taillight bar
    const tailBar = addPart(
      new THREE.BoxGeometry(1.14, 0.05, 0.05),
      taillightMat,
      0,
      0.12,
      1.12
    );
    tailBar.name = "taillight";

    // Rear diffuser & quad exhaust tips
    addPart(new THREE.BoxGeometry(1.12, 0.12, 0.12), carbonMat, 0, -0.09, 1.11);
    for (const ex of [-0.36, -0.24, 0.24, 0.36]) {
      addPart(
        new THREE.CylinderGeometry(0.032, 0.032, 0.1, 8),
        exhaustMat,
        ex,
        -0.08,
        1.15,
        Math.PI / 2
      );
    }

    return group;
  }

  // Coordinates are in the OBJ model's space: forward is -z, driver sits on +x
  // (right-hand drive). Only parts above beltY show through the windows.
  createInterior() {
    const cabins: Record<
      CarType,
      {
        halfWidth: number;
        beltY: number;
        roofY: number;
        frontZ: number;
        rearZ: number;
        rearBench: boolean;
        upholstery: number;
      }
    > = {
      pickup: {
        halfWidth: 0.48,
        beltY: 0.24,
        roofY: 0.58,
        frontZ: -0.38,
        rearZ: 0.21,
        rearBench: false,
        upholstery: 0x4a3a2e
      },
      sedan: {
        halfWidth: 0.44,
        beltY: 0.19,
        roofY: 0.6,
        frontZ: -0.54,
        rearZ: 0.7,
        rearBench: true,
        upholstery: 0x2c2c31
      },
      jeep: {
        halfWidth: 0.49,
        beltY: 0.21,
        roofY: 0.68,
        frontZ: -0.33,
        rearZ: 0.96,
        rearBench: true,
        upholstery: 0x6b5338
      },
      supercar: {
        halfWidth: 0.42,
        beltY: 0.18,
        roofY: 0.45,
        frontZ: -0.45,
        rearZ: 0.26,
        rearBench: false,
        upholstery: 0x991b1b
      }
    };
    const cabin = cabins[this.carType];
    const { halfWidth, beltY, roofY, frontZ, rearZ } = cabin;

    const interior = new THREE.Group();
    const seatMaterial = new THREE.MeshLambertMaterial({
      color: cabin.upholstery
    });
    const dashMaterial = new THREE.MeshLambertMaterial({ color: 0x1c1c1f });
    const trimMaterial = new THREE.MeshLambertMaterial({ color: 0x0e0e10 });
    const gaugeMaterial = new THREE.MeshBasicMaterial({ color: 0x4fd1ff });

    const dash = new THREE.Mesh(
      new THREE.BoxGeometry(halfWidth * 2, 0.1, 0.16),
      dashMaterial
    );
    dash.position.set(0, beltY, frontZ + 0.08);
    interior.add(dash);

    const gauges = new THREE.Mesh(
      new THREE.PlaneGeometry(0.16, 0.04),
      gaugeMaterial
    );
    gauges.position.set(halfWidth * 0.45, beltY + 0.051, frontZ + 0.1);
    gauges.rotation.x = -Math.PI / 2 + 0.5;
    interior.add(gauges);

    const steeringWheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.014, 6, 16),
      trimMaterial
    );
    steeringWheel.position.set(halfWidth * 0.45, beltY + 0.09, frontZ + 0.2);
    steeringWheel.rotation.x = -0.45;
    interior.add(steeringWheel);

    const steeringColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6),
      trimMaterial
    );
    steeringColumn.position.set(halfWidth * 0.45, beltY + 0.05, frontZ + 0.15);
    steeringColumn.rotation.x = Math.PI / 2 - 0.45;
    interior.add(steeringColumn);

    const mirror = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.03, 0.015),
      trimMaterial
    );
    mirror.position.set(0, roofY - 0.06, frontZ + 0.05);
    interior.add(mirror);

    const addSeatBack = (x: number, z: number, width: number) => {
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.3, 0.06),
        seatMaterial
      );
      back.position.set(x, beltY + 0.05, z);
      back.rotation.x = 0.15;
      interior.add(back);

      const headrestCount = width > 0.4 ? 2 : 1;
      for (let i = 0; i < headrestCount; i++) {
        const headrest = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.08, 0.05),
          seatMaterial
        );
        const offset =
          headrestCount === 2 ? (i === 0 ? -width / 4 : width / 4) : 0;
        headrest.position.set(x + offset, beltY + 0.25, z + 0.03);
        headrest.rotation.x = 0.15;
        interior.add(headrest);
      }
    };

    const frontSeatZ = cabin.rearBench
      ? frontZ + (rearZ - frontZ) * 0.45
      : rearZ - 0.08;
    const seatX = halfWidth * 0.45;
    addSeatBack(seatX, frontSeatZ, 0.26);
    addSeatBack(-seatX, frontSeatZ, 0.26);
    if (cabin.rearBench) {
      addSeatBack(0, rearZ - 0.12, halfWidth * 1.7);
    }

    return interior;
  }
}

export class RemoteCar {
  group = new THREE.Group();
  carType: CarType;
  private scene: THREE.Scene;
  private targetPos = new THREE.Vector3();
  private targetYaw = 0;
  private currentYaw = 0;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    carType: CarType,
    loaderManager: THREE.LoadingManager,
    x: number,
    y: number,
    z: number,
    yaw: number
  ) {
    this.scene = scene;
    this.carType = carType;
    this.targetPos.set(x, y, z);
    this.targetYaw = yaw;
    this.currentYaw = yaw;
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;

    const { color, wheelHeight, bodyOffset } = CAR_SPECS[carType];

    if (carType === "supercar") {
      const supercar = Car.createSupercarMesh(color);
      supercar.position.y = bodyOffset;
      this.group.add(supercar);
    } else {
      loadModel(carType, loaderManager).then((template) => {
        if (this.disposed) return;
        const obj = template.clone();
        obj.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          child.userData.shared = true;
          child.castShadow = true;
          child.receiveShadow = true;
          const name = child.name;
          if (name.includes("body"))
            child.material = new THREE.MeshStandardMaterial({ color });
          else if (name.includes("headlight"))
            child.material = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
          else if (name.includes("taillight"))
            child.material = new THREE.MeshBasicMaterial({ color: 0xff1e27 });
          else if (name.includes("window"))
            child.material = new THREE.MeshPhysicalMaterial({
              metalness: 0,
              roughness: 0.1,
              transmission: 0.85,
              transparent: true,
              opacity: 0.45,
              color: 0xffffff
            });
          else
            child.material = new THREE.MeshStandardMaterial({
              color: 0x3f3f46
            });
        });
        obj.position.y = bodyOffset;
        obj.add(
          createTaillights(
            carType,
            new THREE.MeshBasicMaterial({ color: 0xcc1111 })
          )
        );
        this.group.add(obj);
      });
    }

    const wheelMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
    (Object.keys(WHEEL_OFFSETS) as WheelId[]).forEach((id) => {
      const front = id === "LF" || id === "RF";
      const geo = new THREE.CylinderGeometry(0.22, 0.22, front ? 0.2 : 0.25, 16);
      geo.rotateZ(Math.PI / 2);
      const wheel = new THREE.Mesh(geo, wheelMat);
      wheel.castShadow = true;
      wheel.position.set(WHEEL_OFFSETS[id].x, wheelHeight, WHEEL_OFFSETS[id].z);
      this.group.add(wheel);
    });

    this.scene.add(this.group);
  }

  setTarget(x: number, y: number, z: number, yaw: number) {
    this.targetPos.set(x, y, z);
    this.targetYaw = yaw;
  }

  update(delta: number) {
    const t = Math.min(1, delta * 12);
    this.group.position.lerp(this.targetPos, t);
    let diff = this.targetYaw - this.currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentYaw += diff * t;
    this.group.rotation.y = this.currentYaw;
  }

  dispose() {
    this.disposed = true;
    this.scene.remove(this.group);
    disposeObject(this.group);
  }
}

export const disposeObject = (object: THREE.Object3D) => {
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh || child instanceof THREE.Points)) return;
    if (!child.userData.shared) child.geometry?.dispose();
    const materials = Array.isArray(child.material)
      ? child.material
      : [child.material];
    materials.forEach((material: THREE.Material & { map?: THREE.Texture }) => {
      material.map?.dispose();
      material.dispose();
    });
  });
};
