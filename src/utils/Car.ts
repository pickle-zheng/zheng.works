import * as THREE from "three";
import * as CANNON from "cannon-es";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";

export class Car {
  car: THREE.Group;
  type: string;
  scene: THREE.Scene;
  world: CANNON.World;
  carBody: CANNON.Body;
  wheelLBMesh: THREE.Mesh;
  wheelRBMesh: THREE.Mesh;
  wheelLFMesh: THREE.Mesh;
  wheelRFMesh: THREE.Mesh;
  wheelLBBody: CANNON.Body | undefined;
  wheelRBBody: CANNON.Body | undefined;
  wheelLFBody: CANNON.Body | undefined;
  wheelRFBody: CANNON.Body | undefined;
  constraintLF: CANNON.HingeConstraint | undefined;
  constraintRF: CANNON.HingeConstraint | undefined;
  constraintLB: CANNON.HingeConstraint | undefined;
  constraintRB: CANNON.HingeConstraint | undefined;
  labelBox: HTMLDivElement;
  label: HTMLDivElement;
  messageTimeout: NodeJS.Timeout | null | undefined;
  carType: string;
  userName: string | null;
  constructor(
    scene: THREE.Scene,
    world: CANNON.World,
    type: string,
    carType: string,
    loaderManager: THREE.LoadingManager,
    userName: string | null,
    carPosition?: THREE.Vector3
  ) {
    this.carType = carType;
    let carBodyColor: number;
    let carMass: number;
    let carBodyHeight: number;
    let wheelConstraintHeight: number;
    let bodyHeightOffset: number;
    this.userName = userName !== "unknown" ? userName : null;
    switch (this.carType) {
      case "pickup":
        carBodyColor = 0xffbd00;
        carMass = 700;
        carBodyHeight = 0.4;
        wheelConstraintHeight = -0.5;
        bodyHeightOffset = -0.2;
        break;
      case "sedan":
        carBodyColor = 0xfefefe;
        carMass = 500;
        carBodyHeight = 0.3;
        wheelConstraintHeight = -0.4;
        bodyHeightOffset = -0.2;
        break;
      case "jeep":
        carBodyColor = 0x68cbf8;
        carMass = 800;
        carBodyHeight = 0.5;
        wheelConstraintHeight = -0.6;
        bodyHeightOffset = -0.35;
        break;
      case "supercar":
        carBodyColor = 0xe11d2e;
        carMass = 420;
        carBodyHeight = 0.25;
        wheelConstraintHeight = -0.35;
        bodyHeightOffset = -0.18;
        break;
      default:
        carBodyColor = 0x9e0059;
        carMass = 500;
        carBodyHeight = 0.4;
        wheelConstraintHeight = -0.5;
        bodyHeightOffset = -0.2;
    }

    this.car = new THREE.Group();
    if (this.carType === "supercar") {
      const supercarObj = this.createSupercarMesh(carBodyColor);
      supercarObj.position.y = bodyHeightOffset;
      supercarObj.add(this.createInterior());
      this.car.add(supercarObj);
    } else {
      const loader = new OBJLoader(loaderManager);

      loader.load(`/models/${this.carType}.obj`, (obj) => {
        obj.children.forEach((mesh) => {
          mesh.receiveShadow = true;
          mesh.castShadow = true;
          if (mesh.name.includes("body"))
            // @ts-ignore
            mesh.material = new THREE.MeshPhysicalMaterial({
              metalness: 0,
              roughness: 1,
              reflectivity: 0.2,
              color: carBodyColor
            });
          if (mesh.name.includes("wheel"))
            // @ts-ignore
            mesh.material = new THREE.MeshLambertMaterial({
              color: 0x000000
            });
          if (mesh.name.includes("headlight"))
            // @ts-ignore
            mesh.material = new THREE.MeshLambertMaterial({
              color: 0xfafd0f
            });
          if (mesh.name.includes("taillight"))
            // @ts-ignore
            mesh.material = new THREE.MeshLambertMaterial({ color: 0xff0000 });
          if (mesh.name.includes("bumper"))
            // @ts-ignore
            mesh.material = new THREE.MeshStandardMaterial({ color: 0xffffff });

          if (mesh.name.includes("window"))
            // @ts-ignore
            mesh.material = new THREE.MeshPhysicalMaterial({
              metalness: 0,
              roughness: 0.1,
              transmission: 1,
              reflectivity: 0.5,
              envMapIntensity: 1,
              clearcoat: 0.2,
              clearcoatRoughness: 0.1,
              color: 0xffffff
            });
        });
        obj.position.y = bodyHeightOffset;
        obj.add(this.createInterior());
        this.car.add(obj);
      });
    }

    this.scene = scene;
    this.world = world;
    this.type = type;
    this.labelBox = document.createElement("div");
    this.label = document.createElement("div");
    // const carBodyGeometry: THREE.BoxGeometry = new THREE.BoxGeometry(1, 0.5, 2);
    // const carBodyMesh: THREE.Mesh = new THREE.Mesh(
    //   carBodyGeometry,
    //   new THREE.MeshLambertMaterial({ color: 0xff0000 })
    // );
    // carBodyMesh.position.y = -0.25;
    // carBodyMesh.castShadow = true;
    // carBodyMesh.receiveShadow = true;
    // this.car.add(carBodyMesh);
    // const carCabinMesh: THREE.Mesh = new THREE.Mesh(
    //   new THREE.BoxGeometry(0.9, 0.4, 1),
    //   new THREE.MeshLambertMaterial({ color: 0xffffff })
    // );
    // carCabinMesh.position.y = 0.05;
    // carCabinMesh.position.z = 0.4;
    // carCabinMesh.castShadow = true;
    this.car.layers.enableAll();
    this.labelBox.className = "labelBox";
    this.labelBox.appendChild(this.label);
    this.label.textContent = "";
    this.label.className = "label";

    const label = new CSS2DObject(this.labelBox);
    label.position.set(0, 0, 0);
    this.car.add(label);
    label.layers.set(0);

    if (carPosition) {
      this.car.position.copy(carPosition);
    } else {
      this.car.position.y = 0.5;
      this.car.position.x = Math.floor(Math.random() * 20) - 10;
      this.car.position.z = Math.floor(Math.random() * 20) - 10;
    }

    // heade lights
    const headlightL = new THREE.SpotLight(0xffffff, 0.5);
    const headlightLChaseL = new THREE.Object3D();
    headlightLChaseL.position.set(-0.5, -0.3, -100);
    headlightL.position.set(-0.5, -0.2, -0.5);
    headlightL.target = headlightLChaseL;
    headlightL.shadow.mapSize.width = 512;
    headlightL.shadow.mapSize.height = 512;
    headlightL.shadow.camera.near = 0.5;
    headlightL.shadow.camera.far = 20;
    headlightL.shadow.camera.fov = 5;
    headlightL.shadow.blurSamples = 10;
    headlightL.angle = Math.PI / 5;
    headlightL.decay = 0.5;
    headlightL.penumbra = 0.5;
    headlightL.intensity = 0.5;
    this.car.add(headlightL);
    this.car.add(headlightL.target);
    // const spotLightHelperL = new THREE.SpotLightHelper(headlightL);
    // this.scene.add(spotLightHelperL);

    const headlightR = new THREE.SpotLight(0xffffff, 0.5);
    const headlightLChaseR = new THREE.Object3D();
    headlightLChaseR.position.set(0.5, -0.3, -100);
    headlightR.position.set(0.5, -0.2, -0.5);
    headlightR.target = headlightLChaseR;
    headlightR.shadow.mapSize.width = 512;
    headlightR.shadow.mapSize.height = 512;
    headlightR.shadow.camera.near = 0.5;
    headlightR.shadow.camera.far = 20;
    headlightR.shadow.camera.fov = 5;
    headlightR.shadow.blurSamples = 10;
    headlightR.angle = Math.PI / 6;
    headlightR.decay = 0.5;
    headlightR.penumbra = 0.5;
    headlightR.intensity = 0.5;
    this.car.add(headlightR);
    this.car.add(headlightR.target);
    // const spotLightHelper = new THREE.SpotLightHelper(headlightR);
    // this.scene.add(spotLightHelper);

    // this.car.add(carCabinMesh);

    this.scene.add(this.car);

    const carBodyShape = new CANNON.Box(new CANNON.Vec3(0.6, carBodyHeight, 1));
    this.carBody = new CANNON.Body({ mass: carMass });
    this.carBody.addShape(carBodyShape);
    this.carBody.linearDamping = 0;
    this.carBody.position.x = this.car.position.x;
    this.carBody.position.y = this.car.position.y;
    this.carBody.position.z = this.car.position.z;
    this.world.addBody(this.carBody);

    //attach wheels
    const wheelMaterial = new CANNON.Material("wheelMaterial");
    wheelMaterial.friction = 0.5;
    wheelMaterial.restitution = 0.5;
    const wheelMeshMaterial = new THREE.MeshLambertMaterial({
      color: 0x000000
    });
    const wheelLFGeometry: THREE.CylinderGeometry = new THREE.CylinderGeometry(
      0.22,
      0.22,
      0.2,
      20
    );
    wheelLFGeometry.rotateZ(Math.PI / 2);
    this.wheelLFMesh = new THREE.Mesh(wheelLFGeometry, wheelMeshMaterial);
    if (type === "remote") {
      this.wheelLFMesh.position.x = -0.5;
      this.wheelLFMesh.position.y = -0.5;
      this.wheelLFMesh.position.z = -0.6;
    } else {
      this.wheelLFMesh.position.x = this.car.position.x - 0.5;
      this.wheelLFMesh.position.y = 0.5;
      this.wheelLFMesh.position.z = this.car.position.z - 0.6;
    }
    this.wheelLFMesh.castShadow = true;
    // wheel geometries
    const wheelRFGeometry: THREE.CylinderGeometry = new THREE.CylinderGeometry(
      0.22,
      0.22,
      0.2,
      20
    );
    wheelRFGeometry.rotateZ(Math.PI / 2);
    this.wheelRFMesh = new THREE.Mesh(wheelRFGeometry, wheelMeshMaterial);
    if (type === "remote") {
      this.wheelRFMesh.position.x = 0.5;
      this.wheelRFMesh.position.y = -0.5;
      this.wheelRFMesh.position.z = -0.6;
    } else {
      this.wheelRFMesh.position.x = this.car.position.x + 0.5;
      this.wheelRFMesh.position.y = 0.5;
      this.wheelRFMesh.position.z = this.car.position.z - 0.6;
    }
    this.wheelRFMesh.castShadow = true;
    const wheelLBGeometry: THREE.CylinderGeometry = new THREE.CylinderGeometry(
      0.22,
      0.22,
      0.25,
      20
    );
    wheelLBGeometry.rotateZ(Math.PI / 2);
    this.wheelLBMesh = new THREE.Mesh(wheelLBGeometry, wheelMeshMaterial);
    if (type === "remote") {
      this.wheelLBMesh.position.x = -0.5;
      this.wheelLBMesh.position.y = -0.5;
      this.wheelLBMesh.position.z = 0.6;
    } else {
      this.wheelLBMesh.position.x = this.car.position.x - 0.5;
      this.wheelLBMesh.position.y = 0.5;
      this.wheelLBMesh.position.z = this.car.position.z + 0.6;
    }
    this.wheelLBMesh.castShadow = true;
    const wheelRBGeometry: THREE.CylinderGeometry = new THREE.CylinderGeometry(
      0.22,
      0.22,
      0.25,
      20
    );
    wheelRBGeometry.rotateZ(Math.PI / 2);
    this.wheelRBMesh = new THREE.Mesh(wheelRBGeometry, wheelMeshMaterial);
    if (type === "remote") {
      this.wheelRBMesh.position.x = 0.5;
      this.wheelRBMesh.position.y = -0.5;
      this.wheelRBMesh.position.z = 0.6;
    } else {
      this.wheelRBMesh.position.x = this.car.position.x + 0.5;
      this.wheelRBMesh.position.y = 0.5;
      this.wheelRBMesh.position.z = this.car.position.z + 0.6;
    }
    this.wheelRBMesh.castShadow = true;

    if (type === "host") {
      this.scene.add(this.wheelRFMesh);
      this.scene.add(this.wheelLFMesh);
      this.scene.add(this.wheelRBMesh);
      this.scene.add(this.wheelLBMesh);
    } else {
      this.car.add(this.wheelRFMesh);
      this.car.add(this.wheelLFMesh);
      this.car.add(this.wheelRBMesh);
      this.car.add(this.wheelLBMesh);
    }

    // wheel bodies
    if (type === "host") {
      const wheelLFShape = new CANNON.Sphere(0.22);
      this.wheelLFBody = new CANNON.Body({
        mass: 500,
        material: wheelMaterial
      });
      this.wheelLFBody.addShape(wheelLFShape);
      this.wheelLFBody.position.x = this.wheelLFMesh.position.x;
      this.wheelLFBody.position.y = this.wheelLFMesh.position.y;
      this.wheelLFBody.position.z = this.wheelLFMesh.position.z;
      this.world.addBody(this.wheelLFBody);

      const wheelRFShape = new CANNON.Sphere(0.22);
      this.wheelRFBody = new CANNON.Body({
        mass: 500,
        material: wheelMaterial
      });
      this.wheelRFBody.addShape(wheelRFShape);
      this.wheelRFBody.position.x = this.wheelRFMesh.position.x;
      this.wheelRFBody.position.y = this.wheelRFMesh.position.y;
      this.wheelRFBody.position.z = this.wheelRFMesh.position.z;
      this.world.addBody(this.wheelRFBody);

      const wheelLBShape = new CANNON.Sphere(0.22);
      this.wheelLBBody = new CANNON.Body({
        mass: 600,
        material: wheelMaterial
      });
      this.wheelLBBody.addShape(wheelLBShape);
      this.wheelLBBody.position.x = this.wheelLBMesh.position.x;
      this.wheelLBBody.position.y = this.wheelLBMesh.position.y;
      this.wheelLBBody.position.z = this.wheelLBMesh.position.z;
      this.world.addBody(this.wheelLBBody);

      const wheelRBShape = new CANNON.Sphere(0.22);
      this.wheelRBBody = new CANNON.Body({
        mass: 600,
        material: wheelMaterial
      });
      this.wheelRBBody.addShape(wheelRBShape);
      this.wheelRBBody.position.x = this.wheelRBMesh.position.x;
      this.wheelRBBody.position.y = this.wheelRBMesh.position.y;
      this.wheelRBBody.position.z = this.wheelRBMesh.position.z;
      this.world.addBody(this.wheelRBBody);

      const leftFrontAxis = new CANNON.Vec3(1, 0, 0);
      const rightFrontAxis = new CANNON.Vec3(1, 0, 0);
      const leftBackAxis = new CANNON.Vec3(1, 0, 0);
      const rightBackAxis = new CANNON.Vec3(1, 0, 0);

      this.constraintLF = new CANNON.HingeConstraint(
        this.carBody,
        this.wheelLFBody,
        {
          pivotA: new CANNON.Vec3(-0.5, wheelConstraintHeight, -0.6),
          axisA: leftFrontAxis,
          maxForce: 1e6
        }
      );
      this.world.addConstraint(this.constraintLF);
      this.constraintRF = new CANNON.HingeConstraint(
        this.carBody,
        this.wheelRFBody,
        {
          pivotA: new CANNON.Vec3(0.5, wheelConstraintHeight, -0.6),
          axisA: rightFrontAxis,
          maxForce: 1e6
        }
      );
      this.world.addConstraint(this.constraintRF);
      this.constraintLB = new CANNON.HingeConstraint(
        this.carBody,
        this.wheelLBBody,
        {
          pivotA: new CANNON.Vec3(-0.5, wheelConstraintHeight, 0.6),
          axisA: leftBackAxis,
          maxForce: 1e6
        }
      );
      this.world.addConstraint(this.constraintLB);
      this.constraintRB = new CANNON.HingeConstraint(
        this.carBody,
        this.wheelRBBody,
        {
          pivotA: new CANNON.Vec3(0.5, wheelConstraintHeight, 0.6),
          axisA: rightBackAxis,
          maxForce: 1e6
        }
      );
      this.world.addConstraint(this.constraintRB);
      //rear wheel drive
      this.constraintLB.enableMotor();
      this.constraintRB.enableMotor();
    }
  }

  createSupercarMesh(bodyColor: number) {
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

    // Cabin roof & A/B pillars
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
    addPart(new THREE.BoxGeometry(1.14, 0.05, 0.05), taillightMat, 0, 0.12, 1.12);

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
    const cabins: {
      [carType: string]: {
        halfWidth: number;
        beltY: number;
        roofY: number;
        frontZ: number;
        rearZ: number;
        rearBench: boolean;
        upholstery: number;
      };
    } = {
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
    const cabin = cabins[this.carType] ?? cabins.pickup;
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

  addChaseCam(chaseCam: THREE.Object3D) {
    this.car.add(chaseCam);
  }

  addMessage(msg: string) {
    this.label.textContent = msg;
    this.labelBox.classList.add("show");
    if (this.messageTimeout) clearTimeout(this.messageTimeout);
    this.messageTimeout = setTimeout(
      () => {
        this.label.textContent = "";
        this.labelBox.classList.remove("show");
      },
      msg.length < 5 ? 5000 : msg.length * 1000
    );
  }

  updateCarPosition(
    carPosition?: THREE.Vector3,
    carRotation?: THREE.Quaternion,
    wheelPosition?: {
      LF: THREE.Vector3;
      RF: THREE.Vector3;
      LB: THREE.Vector3;
      RB: THREE.Vector3;
    },
    wheelRotation?: {
      LF: THREE.Quaternion;
      RF: THREE.Quaternion;
      LB: THREE.Quaternion;
      RB: THREE.Quaternion;
    }
  ) {
    if (carPosition && carRotation && wheelPosition && wheelRotation) {
      this.car.position.lerp(carPosition, 0.1);
      this.car.position.set(carPosition.x, carPosition.y, carPosition.z);
      this.car.quaternion.set(
        carRotation.x,
        carRotation.y,
        carRotation.z,
        carRotation.w
      );
      this.carBody.position.set(carPosition.x, carPosition.y, carPosition.z);
      this.carBody.quaternion.set(
        carRotation.x,
        carRotation.y,
        carRotation.z,
        carRotation.w
      );
    } else if (
      this.wheelLFBody &&
      this.wheelRFBody &&
      this.wheelLBBody &&
      this.wheelRBBody
    ) {
      this.car.position.set(
        this.carBody.position.x,
        this.carBody.position.y,
        this.carBody.position.z
      );

      this.car.quaternion.set(
        this.carBody.quaternion.x,
        this.carBody.quaternion.y,
        this.carBody.quaternion.z,
        this.carBody.quaternion.w
      );

      this.wheelLFMesh.position.set(
        this.wheelLFBody.position.x,
        this.wheelLFBody.position.y,
        this.wheelLFBody.position.z
      );
      this.wheelLFMesh.quaternion.set(
        this.wheelLFBody.quaternion.x,
        this.wheelLFBody.quaternion.y,
        this.wheelLFBody.quaternion.z,
        this.wheelLFBody.quaternion.w
      );

      this.wheelRFMesh.position.set(
        this.wheelRFBody.position.x,
        this.wheelRFBody.position.y,
        this.wheelRFBody.position.z
      );
      this.wheelRFMesh.quaternion.set(
        this.wheelRFBody.quaternion.x,
        this.wheelRFBody.quaternion.y,
        this.wheelRFBody.quaternion.z,
        this.wheelRFBody.quaternion.w
      );

      this.wheelLBMesh.position.set(
        this.wheelLBBody.position.x,
        this.wheelLBBody.position.y,
        this.wheelLBBody.position.z
      );
      this.wheelLBMesh.quaternion.set(
        this.wheelLBBody.quaternion.x,
        this.wheelLBBody.quaternion.y,
        this.wheelLBBody.quaternion.z,
        this.wheelLBBody.quaternion.w
      );

      this.wheelRBMesh.position.set(
        this.wheelRBBody.position.x,
        this.wheelRBBody.position.y,
        this.wheelRBBody.position.z
      );
      this.wheelRBMesh.quaternion.set(
        this.wheelRBBody.quaternion.x,
        this.wheelRBBody.quaternion.y,
        this.wheelRBBody.quaternion.z,
        this.wheelRBBody.quaternion.w
      );
    }
  }

  removeCar() {
    this.scene.remove(this.car);
    this.scene.remove(this.wheelLBMesh);
    this.scene.remove(this.wheelRBMesh);
    this.scene.remove(this.wheelLFMesh);
    this.scene.remove(this.wheelRFMesh);
    this.world.removeBody(this.carBody);
    if (this.wheelLBBody) this.world.removeBody(this.wheelLBBody);
    if (this.wheelRBBody) this.world.removeBody(this.wheelRBBody);
    if (this.wheelLFBody) this.world.removeBody(this.wheelLFBody);
    if (this.wheelRFBody) this.world.removeBody(this.wheelRFBody);
    if (this.constraintLF) this.world.removeConstraint(this.constraintLF);
    if (this.constraintRF) this.world.removeConstraint(this.constraintRF);
    if (this.constraintLB) this.world.removeConstraint(this.constraintLB);
    if (this.constraintRB) this.world.removeConstraint(this.constraintRB);
  }
}
