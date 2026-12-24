import * as THREE from "three";
import * as CANNON from "cannon-es";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Car, CarType, CAR_TYPES, disposeObject } from "./Car";
import { Tree } from "./Tree";
import { ExperienceBlock } from "./ExperienceBlock";
import { CATSection } from "./CATSection";
import { Playground } from "./Playground";
import { Collectibles } from "./Collectibles";
import { Dust, SkidMarks } from "./Effects";
import { Sound } from "./Sound";
import { Multiplayer } from "./Multiplayer";
import { NeighborhoodWorld } from "./NeighborhoodWorld";
import {
  fetchOsmNeighborhood,
  loadSatelliteGroundTexture
} from "./OsmMapData";
import {
  EXPERIENCES,
  GROUND_SIZE,
  SectionId,
  SECTIONS
} from "./portfolioData";

// The car is roughly 2.25× smaller than a real one, so m/s is scaled to feel right.
const KMH_PER_MS = 3.6 * 2.25;
const BACKGROUND = 0x18181a;

export type WorldMode = "portfolio" | "neighborhood";

export type PoolSettings = {
  chaseCam: boolean;
  night: boolean;
  muted: boolean;
  carType: CarType;
  worldMode: WorldMode;
  satelliteGround: boolean;
};

// Normalized speed thresholds for 4 long forward gears (with hysteresis to avoid hunting).
const GEAR_MAX = [0, 0.28, 0.54, 0.78, 1.0];
const GEAR_DOWN = [0, 0, 0.18, 0.42, 0.66];
const GEAR_ACCEL = [0.45, 0.45, 0.35, 0.27, 0.2];

export type PoolCallbacks = {
  onProgress?: (progress: number) => void;
  onLoaded?: () => void;
  onSpeed?: (kmh: number) => void;
  onGear?: (gear: string) => void;
  onNearbyExperience?: (id: string | null) => void;
  onGoal?: (goals: number) => void;
  onCollect?: (collected: number, total: number) => void;
  onCarMove?: (x: number, z: number, yaw: number) => void;
  onSettings?: (settings: PoolSettings) => void;
  onPeersChange?: (count: number) => void;
};

export class PortfolioPool {
  scene = new THREE.Scene();
  world = new CANNON.World();
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer | null = null;
  bloomPass: UnrealBloomPass | null = null;
  loaderManager = new THREE.LoadingManager();
  sound = new Sound();
  callbacks: PoolCallbacks;
  lowPower: boolean;

  hostCar: Car;
  hostCarTypeIndex = 0;
  experienceBlocks: ExperienceBlock[];
  catSection: CATSection;
  playground: Playground;
  collectibles: Collectibles;
  skidMarks: SkidMarks;
  dust: Dust;
  multiplayer: Multiplayer;
  sunLights: THREE.DirectionalLight[] = [];
  sunOffsets: THREE.Vector3[] = [];
  moonLight: THREE.HemisphereLight;
  groundSize = { x: GROUND_SIZE, y: GROUND_SIZE };
  portfolioObjects: THREE.Object3D[] = [];
  portfolioBodies: CANNON.Body[] = [];
  neighborhood: NeighborhoodWorld | null = null;
  neighborhoodRequestId = 0;

  settings: PoolSettings;
  goals = 0;
  forwardVelocity = 0;
  rightVelocity = 0;
  smoothedWheelSpeed = 0;
  heldKeys: Record<string, boolean> = {};
  nearbyExperience: string | null = null;
  lastSpeed = -1;
  lastMoveReport = 0;
  loaded = false;
  pixelRatio = 1;
  perfFrames = 0;
  perfTime = 0;
  localBallTouch = 0;
  lastBallTouch = 0;
  joinedAt = Date.now();
  hasUserPickedCar = false;
  gear = 1;
  shiftTimer = 0;
  lastGearLabel = "1";

  timer = new THREE.Timer();
  frame = 0;
  disposed = false;

  carForward = new THREE.Vector3(0, 0, -1);
  smoothForward = new THREE.Vector3(0, 0, -1);
  chaseOffset = new THREE.Vector3();
  chaseLookAtTarget = new THREE.Vector3();
  smoothLookAt = new THREE.Vector3();
  topDownTarget = new THREE.Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    { lowPower = false, callbacks = {} }: { lowPower?: boolean; callbacks?: PoolCallbacks } = {}
  ) {
    this.callbacks = callbacks;
    this.lowPower = lowPower;
    this.settings = {
      chaseCam: false,
      night: false,
      muted: this.sound.muted,
      carType: CAR_TYPES[0],
      worldMode: "portfolio",
      satelliteGround: false
    };

    this.loaderManager.onProgress = (_url, loaded, total) =>
      this.callbacks.onProgress?.(loaded / total);
    this.loaderManager.onLoad = () => {
      this.loaded = true;
      if (!this.disposed) this.prewarm();
      this.callbacks.onLoaded?.();
    };

    this.scene.background = new THREE.Color(BACKGROUND);

    const shadowSize = lowPower ? 1024 : 2048;
    const sunConfigs = lowPower
      ? [{ intensity: 1.4, position: [45, 75, 24] }]
      : [
          { intensity: 0.9, position: [45, 75, 24] },
          { intensity: 1, position: [-35, 50, -23] }
        ];
    sunConfigs.forEach(({ intensity, position }, index) => {
      const light = new THREE.DirectionalLight(0xffffff, intensity);
      light.position.set(position[0], position[1], position[2]);
      light.userData.dayIntensity = intensity;
      // Each shadow-casting light re-renders the whole scene, so only the key light casts.
      light.castShadow = index === 0;
      light.shadow.mapSize.set(shadowSize, shadowSize);
      light.shadow.camera.near = 0.5;
      light.shadow.camera.far = 220;
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.03;
      const d = 90;
      light.shadow.camera.left = -d;
      light.shadow.camera.right = d;
      light.shadow.camera.top = d;
      light.shadow.camera.bottom = -d;
      this.scene.add(light);
      this.scene.add(light.target);
      this.sunLights.push(light);
      this.sunOffsets.push(new THREE.Vector3(position[0], position[1], position[2]));
    });
    this.moonLight = new THREE.HemisphereLight(0x8fa8ff, 0x0b0b12, 0);
    this.scene.add(this.moonLight);

    this.camera = new THREE.PerspectiveCamera(
      30,
      window.innerWidth / window.innerHeight,
      0.1,
      1000
    );
    this.camera.position.set(1, 10, -10);
    this.camera.up.set(0, 0, 1);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !lowPower,
      powerPreference: "high-performance"
    });
    this.pixelRatio = Math.min(window.devicePixelRatio, lowPower ? 1.25 : 1.5);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.world.gravity.set(0, -50, 0);
    // Neighborhood mode can add hundreds of static building colliders;
    // SAP broadphase keeps that cheap (naive O(n^2) pairs would spike).
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);

    // Permanent infinite ground plane at y = 0 shared by both Portfolio and Neighborhood modes.
    const groundMaterial = new CANNON.Material("groundMaterial");
    groundMaterial.friction = 0.6;
    groundMaterial.restitution = 0.6;
    const groundBody = new CANNON.Body({ mass: 0, material: groundMaterial });
    groundBody.addShape(new CANNON.Plane());
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(groundBody);

    this.hostCar = this.spawnCar(SECTIONS[0].x, SECTIONS[0].z, SECTIONS[0].yaw);
    this.skidMarks = new SkidMarks(this.scene, lowPower ? 300 : 600);
    this.dust = new Dust(this.scene, lowPower ? 40 : 80);

    const baseSceneCount = this.scene.children.length;
    const baseBodies = new Set(this.world.bodies);

    this.createGround();

    const treeCount = lowPower ? 12 : 25;
    for (let i = 0; i < treeCount; i++) {
      new Tree(this.scene, this.world, "normal", {
        x: Math.random() * GROUND_SIZE - GROUND_SIZE / 2,
        z: Math.random() * GROUND_SIZE - GROUND_SIZE / 2
      });
    }

    this.experienceBlocks = EXPERIENCES.map(
      (experience) =>
        new ExperienceBlock(
          this.scene,
          this.world,
          experience.position,
          experience.size,
          experience.image,
          this.loaderManager
        )
    );
    this.catSection = new CATSection(this.scene, this.world);
    this.playground = new Playground(this.scene, this.world);
    this.collectibles = new Collectibles(this.scene);

    this.portfolioObjects = this.scene.children.slice(baseSceneCount);
    this.portfolioBodies = this.world.bodies.filter((b) => !baseBodies.has(b));

    this.multiplayer = new Multiplayer(this.scene, this.loaderManager, {
      onPeersChange: (count) => this.callbacks.onPeersChange?.(count),
      onPeerState: (state, taken) => {
        if (this.hasUserPickedCar) return;
        const current = CAR_TYPES[this.hostCarTypeIndex];
        if (!taken.has(current)) return;
        // Only the newer arrival rotates so existing visitors keep their car.
        if (state.joinedAt !== undefined && state.joinedAt > this.joinedAt) {
          return;
        }
        const freeIndex = CAR_TYPES.findIndex((type) => !taken.has(type));
        if (freeIndex === -1 || freeIndex === this.hostCarTypeIndex) return;
        this.hostCarTypeIndex = freeIndex;
        const { x, z } = this.hostCar.carBody.position;
        this.replaceCar(x, z, this.carYaw());
        this.emitSettings();
      },
      onBallState: (state) => {
        if (state.touchTime < this.lastBallTouch) return;
        this.lastBallTouch = state.touchTime;
        this.playground.applyBallState(state);
      }
    });
    this.playground.ballBody.addEventListener("collide", this.onBallCollide);

    document.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("resize", this.onResize);
    this.timer.connect(document);

    this.callbacks.onCollect?.(0, this.collectibles.total);
    this.emitSettings();
    this.animate();
  }

  private createGround() {
    const geometry = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE);
    const base = new THREE.Mesh(
      geometry,
      new THREE.MeshPhongMaterial({ color: BACKGROUND })
    );
    base.rotateX(-Math.PI / 2);
    base.receiveShadow = true;
    this.scene.add(base);

    const texture = new THREE.TextureLoader(this.loaderManager).load(
      this.lowPower ? "/images/ground-2048.webp" : "/images/ground-4096.webp"
    );
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const markings = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        map: texture,
        transparent: true,
        side: THREE.DoubleSide
      })
    );
    markings.rotateX(-Math.PI / 2);
    markings.rotateZ(Math.PI);
    markings.position.y = 0.1;
    markings.receiveShadow = true;
    this.scene.add(markings);
  }

  private spawnCar(x: number, z: number, yaw: number) {
    const car = new Car(
      this.scene,
      this.world,
      CAR_TYPES[this.hostCarTypeIndex],
      this.loaderManager,
      new THREE.Vector3(x, 0.5, z),
      yaw
    );
    car.setNight(this.settings.night);
    car.carBody.addEventListener("collide", this.onCarCollide);
    this.resetDriveState(x, z, yaw);
    return car;
  }

  private resetDriveState(x: number, z: number, yaw: number) {
    this.forwardVelocity = 0;
    this.rightVelocity = 0;
    this.smoothedWheelSpeed = 0;
    this.skidMarks?.stop();
    this.sound.setSlide(0);
    this.smoothForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.smoothLookAt.set(x, 1, z).addScaledVector(this.smoothForward, 4);
  }

  private replaceCar(x: number, z: number, yaw: number) {
    this.hostCar.carBody.removeEventListener("collide", this.onCarCollide);
    this.hostCar.dispose();
    this.hostCar = this.spawnCar(x, z, yaw);
  }

  private moveCar(x: number, z: number, yaw: number) {
    this.hostCar.teleport(new THREE.Vector3(x, 0.5, z), yaw);
    this.resetDriveState(x, z, yaw);
  }

  private carYaw() {
    this.carForward.set(0, 0, -1).applyQuaternion(this.hostCar.car.quaternion);
    return Math.atan2(-this.carForward.x, -this.carForward.z);
  }

  private onCarCollide = (event: { contact: CANNON.ContactEquation }) => {
    this.sound.impact(Math.abs(event.contact.getImpactVelocityAlongNormal()));
  };

  private onBallCollide = (event: { body: CANNON.Body }) => {
    const body = event.body;
    const isHostCar = body === this.hostCar.carBody;
    if (!isHostCar) return;
    const now = Date.now();
    this.localBallTouch = now;
    this.lastBallTouch = now;
    this.multiplayer.broadcastBall(
      { ...this.playground.getBallState(), touchTime: now },
      performance.now(),
      true
    );
  };

  private normalizeKey(key: string) {
    return key.length === 1 ? key.toLowerCase() : key;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) return;
    const key = this.normalizeKey(e.key);
    if (key === "Tab") e.preventDefault();
    this.unlockAudio();
    this.heldKeys[key] = true;
    if (e.repeat) return;

    const section = SECTIONS.find((s) => s.key === key);
    if (section && this.settings.worldMode === "portfolio") this.travelTo(section.id);
    else if (key === "r") this.resetCar();
    else if (key === "Tab") this.nextCar();
    else if (key === "c") this.toggleCamera();
    else if (key === "n") this.toggleNight();
    else if (key === "m") this.toggleMute();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.heldKeys[this.normalizeKey(e.key)] = false;
  };

  private onPointerDown = () => {
    this.unlockAudio();
  };

  private onBlur = () => {
    this.heldKeys = {};
  };

  private onResize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.composer?.setSize(width, height);
  };

  private emitSettings() {
    this.settings = {
      ...this.settings,
      carType: CAR_TYPES[this.hostCarTypeIndex]
    };
    this.callbacks.onSettings?.(this.settings);
  }

  unlockAudio() {
    this.sound.unlock();
  }

  setVirtualKey(key: string, pressed: boolean) {
    if (pressed) this.unlockAudio();
    this.heldKeys[key] = pressed;
  }

  travelTo(id: SectionId) {
    const section = SECTIONS.find((s) => s.id === id);
    if (!section) return;
    this.moveCar(section.x, section.z, section.yaw);
    if (id === "projects") this.catSection.play();
  }

  resetCar() {
    if (this.settings.worldMode === "neighborhood" && this.neighborhood) {
      const { x, z, yaw } = this.neighborhood.spawn;
      this.moveCar(x, z, yaw);
      return;
    }
    const { x, z } = this.hostCar.carBody.position;
    this.moveCar(x, z, this.carYaw());
  }

  private setPortfolioActive(active: boolean) {
    for (const obj of this.portfolioObjects) {
      obj.visible = active;
    }
    if (active) {
      for (const body of this.portfolioBodies) {
        if (!this.world.bodies.includes(body)) {
          this.world.addBody(body);
        }
      }
    } else {
      for (const body of this.portfolioBodies) {
        if (this.world.bodies.includes(body)) {
          this.world.removeBody(body);
        }
      }
    }
  }

  async enterNeighborhood(lat: number, lon: number) {
    const reqId = ++this.neighborhoodRequestId;
    const [osm, satellite] = await Promise.all([
      fetchOsmNeighborhood(lat, lon),
      loadSatelliteGroundTexture(lat, lon).catch(() => null)
    ]);
    if (this.disposed || reqId !== this.neighborhoodRequestId) {
      satellite?.texture.dispose();
      return;
    }

    this.neighborhood?.dispose();
    this.setPortfolioActive(false);

    this.neighborhood = new NeighborhoodWorld(
      this.scene,
      this.world,
      osm,
      satellite,
      this.settings.satelliteGround
    );
    const { x, z, yaw } = this.neighborhood.spawn;
    this.moveCar(x, z, yaw);

    if (this.nearbyExperience !== null) {
      this.nearbyExperience = null;
      this.callbacks.onNearbyExperience?.(null);
    }

    this.settings.worldMode = "neighborhood";
    this.emitSettings();
    return {
      buildings: osm.buildings.length + (this.neighborhood?.proceduralCount ?? 0),
      roads: osm.roads.length,
      parks: osm.parks.length
    };
  }

  exitNeighborhood() {
    this.neighborhoodRequestId += 1;
    if (this.neighborhood) {
      this.neighborhood.dispose();
      this.neighborhood = null;
    }
    this.setPortfolioActive(true);
    this.moveCar(SECTIONS[0].x, SECTIONS[0].z, SECTIONS[0].yaw);
    this.settings.worldMode = "portfolio";
    this.emitSettings();
  }

  toggleSatelliteGround() {
    this.settings.satelliteGround = !this.settings.satelliteGround;
    this.neighborhood?.setSatelliteVisible(this.settings.satelliteGround);
    this.emitSettings();
  }

  nextCar() {
    this.hasUserPickedCar = true;
    this.hostCarTypeIndex = (this.hostCarTypeIndex + 1) % CAR_TYPES.length;
    const { x, z } = this.hostCar.carBody.position;
    this.replaceCar(x, z, this.carYaw());
    this.emitSettings();
  }

  toggleCamera() {
    this.settings.chaseCam = !this.settings.chaseCam;
    this.camera.fov = this.settings.chaseCam ? 55 : 30;
    this.camera.updateProjectionMatrix();
    if (this.settings.chaseCam) {
      const yaw = this.carYaw();
      this.smoothForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      this.smoothLookAt
        .copy(this.hostCar.car.position)
        .addScaledVector(this.smoothForward, 4);
      this.smoothLookAt.y = 1;
    }
    this.emitSettings();
  }

  toggleNight() {
    const night = !this.settings.night;
    this.settings.night = night;
    this.sunLights.forEach((light) => {
      light.intensity = night ? 0.08 : light.userData.dayIntensity;
    });
    this.moonLight.intensity = night ? 0.6 : 0;
    this.hostCar.setNight(night);
    this.collectibles.setNight(night);
    if (night && !this.lowPower && !this.composer) this.createComposer();
    this.emitSettings();
  }

  toggleMute() {
    this.settings.muted = !this.settings.muted;
    this.sound.setMuted(this.settings.muted);
    this.emitSettings();
  }

  // Upload textures, compile shaders and build the bloom pipeline behind the
  // loading screen so the first look around or first night toggle doesn't hitch.
  private prewarm() {
    this.scene.traverse((object) => {
      const materials = (object as THREE.Mesh).material;
      if (!materials) return;
      (Array.isArray(materials) ? materials : [materials]).forEach((material) => {
        Object.values(material).forEach((value) => {
          if (value instanceof THREE.Texture) this.renderer.initTexture(value);
        });
      });
    });
    this.renderer.compile(this.scene, this.camera);
    if (!this.lowPower) {
      this.createComposer();
      this.composer?.render();
    }
  }

  private createComposer() {
    const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(size, 0.8, 0.5, 0.8);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  private drive(delta: number) {
    const keys = this.heldKeys;
    const { maxVelocity, turning } = this.hostCar.spec;
    // Tuned per 60fps frame; scale so 120Hz screens drive the same.
    const f = delta * 60;
    let thrusting = false;
    let steering = false;

    const up = keys["w"] || keys["ArrowUp"];
    const down = keys["s"] || keys["ArrowDown"];
    const left = keys["a"] || keys["ArrowLeft"];
    const right = keys["d"] || keys["ArrowRight"];

    if (up || down || left || right) this.catSection.play();

    if (up) {
      if (this.forwardVelocity < 0) this.forwardVelocity = 0;
      if (this.forwardVelocity < maxVelocity) {
        const gearAccel = GEAR_ACCEL[Math.max(1, this.gear)] ?? 0.2;
        const accel = this.shiftTimer > 0 ? 0.08 : gearAccel;
        this.forwardVelocity = Math.min(
          this.forwardVelocity + accel * f,
          maxVelocity
        );
      }
      thrusting = true;
    }
    if (down) {
      if (this.forwardVelocity > 0) this.forwardVelocity = 0;
      if (this.forwardVelocity > -40)
        this.forwardVelocity = Math.max(this.forwardVelocity - 0.5 * f, -40);
      thrusting = true;
    }
    if (left && this.rightVelocity > -turning) {
      this.rightVelocity -= 0.03 * f;
      steering = true;
    } else if (left) steering = true;
    if (right && this.rightVelocity < turning) {
      this.rightVelocity += 0.03 * f;
      steering = true;
    } else if (right) steering = true;

    if (keys[" "]) {
      const brake = 1 * f;
      this.forwardVelocity =
        Math.abs(this.forwardVelocity) <= brake
          ? 0
          : this.forwardVelocity - Math.sign(this.forwardVelocity) * brake;
    }

    if (!thrusting) {
      if (this.forwardVelocity > 0)
        this.forwardVelocity = Math.max(this.forwardVelocity - 0.5 * f, 0);
      if (this.forwardVelocity < 0)
        this.forwardVelocity = Math.min(this.forwardVelocity + 0.25 * f, 0);
    }
    if (!steering) {
      const ease = 0.03 * f;
      this.rightVelocity =
        Math.abs(this.rightVelocity) <= ease
          ? 0
          : this.rightVelocity - Math.sign(this.rightVelocity) * ease;
    }
    this.rightVelocity = THREE.MathUtils.clamp(
      this.rightVelocity,
      -turning,
      turning
    );

    // Speed-sensitive steering: tighter at low speed, calmer at high speed to prevent rollovers.
    const handbrake = Boolean(keys[" "]);
    const speedRatio = Math.min(Math.abs(this.forwardVelocity) / maxVelocity, 1);
    const effectiveSteer = this.rightVelocity * (1 - speedRatio * 0.2);
    // Power drift: full throttle + hard steering at speed breaks rear traction
    // while still driving — steer into the turn, then counter-steer to hold it.
    const powerDrifting =
      !handbrake &&
      Boolean(up) &&
      this.forwardVelocity > maxVelocity * 0.35 &&
      Math.abs(this.rightVelocity) > turning * 0.45 &&
      this.hostCar.speed > 6;
    this.hostCar.drive(this.forwardVelocity, effectiveSteer, handbrake, powerDrifting);
    const reversing = Boolean(down) && !handbrake && this.forwardSpeed() < 0.5;
    this.hostCar.setRearLights(
      handbrake ? "brake" : reversing ? "reverse" : down ? "brake" : "off"
    );
    const rpm = this.updateTransmission(delta, maxVelocity);
    this.sound.setEngine(rpm, thrusting, this.shiftTimer > 0);

    const speed = this.hostCar.speed;
    const kmh = speed * KMH_PER_MS;
    const braking = Boolean(down) || handbrake;
    const brakingSlide =
      braking &&
      kmh > 16 &&
      (handbrake || (this.forwardVelocity <= 0 && this.forwardSpeed() > 1.8));
    this.sound.setSlide(brakingSlide ? Math.min((kmh - 16) / 45, 1) : 0);
    const skidding =
      ((handbrake || powerDrifting) && speed > 3) ||
      (speed > 7 &&
        (Math.abs(this.rightVelocity) > turning * 0.7 ||
          (down && this.forwardVelocity <= 0 && this.forwardSpeed() > 5)));
    const rearWheels = [
      this.hostCar.wheelMeshes.LB.position,
      this.hostCar.wheelMeshes.RB.position
    ];
    if (skidding) this.skidMarks.add(rearWheels);
    else this.skidMarks.stop();
    if (skidding || (up && speed > 1 && speed < 7 && Math.random() < 0.5)) {
      rearWheels.forEach((wheel) => this.dust.emit(wheel));
    }
  }

  private updateTransmission(delta: number, maxVelocity: number) {
    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - delta);

    // Engine and gears follow the rear wheels' actual spin, not the throttle
    // command — so revs drop when the wheels stall against a wall and follow
    // the car when rolling/coasting. Smoothed to hide 60 Hz physics jitter.
    const alpha = Math.min(1, delta * 12);
    this.smoothedWheelSpeed +=
      (this.hostCar.wheelSpeed - this.smoothedWheelSpeed) * alpha;
    const wheelSpeed = this.smoothedWheelSpeed;

    let label: string;
    let rpm: number;

    if (wheelSpeed < -1.5) {
      if (this.gear !== -1) {
        this.gear = -1;
        this.sound.shift(false);
      }
      label = "R";
      rpm = Math.min(Math.abs(wheelSpeed) / 40, 1) * 0.75;
    } else {
      if (this.gear < 1) this.gear = 1;
      const ratio = Math.min(Math.max(wheelSpeed / maxVelocity, 0), 1);

      if (this.gear < 4 && ratio > GEAR_MAX[this.gear]) {
        this.gear += 1;
        this.shiftTimer = 0.14;
        this.sound.shift(true);
      } else if (this.gear > 1 && ratio < GEAR_DOWN[this.gear]) {
        this.gear -= 1;
        this.sound.shift(false);
      }

      label = String(this.gear);
      const low = GEAR_MAX[this.gear - 1];
      const high = GEAR_MAX[this.gear];
      const inGear = THREE.MathUtils.clamp(
        (ratio - low) / (high - low),
        0,
        1
      );
      // 1st gear starts at idle; higher gears drop to ~32% RPM after upshift.
      rpm = this.gear === 1 ? inGear : 0.32 + inGear * 0.68;
    }

    if (label !== this.lastGearLabel) {
      this.lastGearLabel = label;
      this.callbacks.onGear?.(label);
    }
    return rpm;
  }

  private forwardSpeed() {
    this.carForward.set(0, 0, -1).applyQuaternion(this.hostCar.car.quaternion);
    const v = this.hostCar.carBody.velocity;
    return v.x * this.carForward.x + v.z * this.carForward.z;
  }

  private updateSunShadows() {
    const { x, z } = this.hostCar.car.position;
    this.sunLights.forEach((light, index) => {
      const offset = this.sunOffsets[index];
      light.position.set(x + offset.x, offset.y, z + offset.z);
      light.target.position.set(x, 0, z);
      light.target.updateMatrixWorld();
    });
  }

  private updateCamera() {
    const car = this.hostCar.car;
    if (this.settings.chaseCam) {
      this.carForward.set(0, 0, -1).applyQuaternion(car.quaternion);
      this.carForward.y = 0;
      if (this.carForward.lengthSq() > 0.0001) {
        this.carForward.normalize();
        this.smoothForward.lerp(this.carForward, 0.08).normalize();
      }
      const dampedY = (car.position.y - 0.5) * 0.2;
      this.chaseOffset
        .set(car.position.x, 5 + dampedY, car.position.z)
        .addScaledVector(this.smoothForward, -10);
      this.chaseLookAtTarget
        .set(car.position.x, 1 + dampedY, car.position.z)
        .addScaledVector(this.smoothForward, 4);
      this.camera.up.set(0, 1, 0);
      this.camera.position.lerp(this.chaseOffset, 0.07);
      this.smoothLookAt.lerp(this.chaseLookAtTarget, 0.12);
      this.camera.lookAt(this.smoothLookAt);
    } else {
      this.camera.up.set(0, 0, 1);
      this.camera.lookAt(car.position);
      this.topDownTarget.copy(car.position);
      this.topDownTarget.y = 100 / Math.sqrt(Math.min(this.camera.aspect, 1));
      this.camera.position.lerp(this.topDownTarget, 0.02);
    }
  }

  private updateNearbyExperience() {
    const car = this.hostCar.carBody.position;
    let nearest: string | null = null;
    let nearestDistance = Infinity;
    EXPERIENCES.forEach((experience, i) => {
      const block = this.experienceBlocks[i].blockGroup.position;
      const dx = Math.abs(car.x - block.x);
      const dz = Math.abs(car.z - block.z);
      if (dx < experience.size.x / 2 + 5 && dz < experience.size.z / 2 + 5) {
        const distance = dx * dx + dz * dz;
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearest = experience.id;
        }
      }
    });
    if (nearest !== this.nearbyExperience) {
      this.nearbyExperience = nearest;
      this.callbacks.onNearbyExperience?.(nearest);
    }
  }

  private animate = (timestamp?: number) => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.animate);

    this.timer.update(timestamp);
    const delta = Math.min(this.timer.getDelta(), 0.1);
    this.adaptResolution(delta);
    this.world.step(1 / 60, delta, 5);

    this.hostCar.update();
    if (this.settings.worldMode === "portfolio") {
      const scored = this.playground.updateBallPosition();
      if (scored) this.scoreGoal();
      if (this.localBallTouch > 0 && this.localBallTouch === this.lastBallTouch) {
        this.multiplayer.broadcastBall(
          { ...this.playground.getBallState(), touchTime: this.localBallTouch },
          timestamp ?? 0,
          scored
        );
      }
      this.experienceBlocks.forEach((block) => block.updatePosition());
    }

    this.drive(delta);
    this.dust.update(delta);
    this.multiplayer.update(delta);
    const { x, y, z } = this.hostCar.car.position;
    this.multiplayer.broadcast(
      {
        x,
        y,
        z,
        yaw: this.carYaw(),
        carType: this.settings.carType,
        joinedAt: this.joinedAt
      },
      timestamp ?? 0
    );

    if (this.settings.worldMode === "portfolio") {
      if (
        this.collectibles.update(this.timer.getElapsed(), this.hostCar.car.position)
      ) {
        this.sound.collect();
        this.callbacks.onCollect?.(
          this.collectibles.collectedCount,
          this.collectibles.total
        );
      }
      this.updateNearbyExperience();
    }
    this.updateSunShadows();
    this.updateCamera();
    this.reportTelemetry(timestamp ?? 0);

    if (this.settings.night && this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  };

  private adaptResolution(delta: number) {
    if (!this.loaded || document.hidden || delta >= 0.1) return;
    this.perfFrames += 1;
    this.perfTime += delta;
    if (this.perfTime < 2) return;
    const fps = this.perfFrames / this.perfTime;
    this.perfFrames = 0;
    this.perfTime = 0;
    if (fps < 50 && this.pixelRatio > 1) {
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.25);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.composer?.setPixelRatio(this.pixelRatio);
    }
  }

  private scoreGoal() {
    this.goals += 1;
    this.sound.goal();
    this.callbacks.onGoal?.(this.goals);
  }

  private reportTelemetry(now: number) {
    if (now - this.lastMoveReport > 100) {
      this.lastMoveReport = now;
      const kmh = Math.round(this.hostCar.speed * KMH_PER_MS);
      if (kmh !== this.lastSpeed) {
        this.lastSpeed = kmh;
        this.callbacks.onSpeed?.(kmh);
      }
      const { x, z } = this.hostCar.carBody.position;
      this.callbacks.onCarMove?.(x, z, this.carYaw());
    }
  }

  dispose() {
    this.disposed = true;
    this.callbacks = {};
    cancelAnimationFrame(this.frame);
    document.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("resize", this.onResize);
    this.playground.ballBody.removeEventListener("collide", this.onBallCollide);
    this.timer.dispose();
    this.multiplayer.dispose();
    this.hostCar.dispose();
    this.neighborhood?.dispose();
    this.catSection.dispose();
    this.sound.dispose();
    this.scene.traverse((child) => {
      if (child instanceof THREE.Light) child.dispose();
    });
    disposeObject(this.scene);
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
