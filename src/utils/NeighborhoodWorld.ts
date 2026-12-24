import * as THREE from "three";
import * as CANNON from "cannon-es";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  OsmNeighborhoodData,
  Point2D,
  SatelliteGroundData
} from "./OsmMapData";
import { disposeObject } from "./Car";

export type SpawnTransform = {
  x: number;
  z: number;
  yaw: number;
};

const BUILDING_PALETTE = [
  0xd8cfc4,
  0xc9bdb0,
  0xb8afa6,
  0xcfc7be,
  0xa8b2bd,
  0xc7b6a4,
  0xbec5cc,
  0xd4c3b3
];

const FOOTWAY_KINDS = new Set([
  "footway",
  "path",
  "cycleway",
  "pedestrian",
  "steps"
]);

const HOUSE_KINDS = new Set([
  "residential",
  "unclassified",
  "living_street",
  "tertiary"
]);

const HOUSE_PALETTE = [
  0xb08968,
  0xe8dcc8,
  0xcbb7a0,
  0x9aa5ad,
  0xa2675a,
  0xd9c7a7,
  0xbfae9d
];

function polygonToShape(polygon: Point2D[]): THREE.Shape | null {
  if (polygon.length < 3) return null;
  const shape = new THREE.Shape();
  // Shape (x, y) rotated by -PI/2 around X becomes (x, 0, -y), so negate z -> -z
  shape.moveTo(polygon[0][0], -polygon[0][1]);
  for (let i = 1; i < polygon.length; i++) {
    shape.lineTo(polygon[i][0], -polygon[i][1]);
  }
  shape.closePath();
  return shape;
}

function addVertexColor(geometry: THREE.BufferGeometry, hex: number) {
  const count = geometry.attributes.position.count;
  const color = new THREE.Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

function normalizeForMerge(
  geometry: THREE.BufferGeometry
): THREE.BufferGeometry {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  if (nonIndexed !== geometry) geometry.dispose();
  if (!nonIndexed.attributes.normal) nonIndexed.computeVertexNormals();
  // Strip UVs if inconsistent across merged pieces
  if (nonIndexed.attributes.uv) nonIndexed.deleteAttribute("uv");
  return nonIndexed;
}

function buildRibbonGeometry(
  points: Point2D[],
  width: number,
  y: number
): THREE.BufferGeometry | null {
  if (points.length < 2) return null;
  const half = width / 2;
  const positions: number[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const [x1, z1] = points[i];
    const [x2, z2] = points[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = (-dz / len) * half;
    const nz = (dx / len) * half;

    // Two triangles forming a flat quad in XZ, wound so the normal is +Y
    // (up). The previous order produced (0,-1,0) normals, so roads were
    // backface-culled and invisible from the top-down camera.
    positions.push(
      x1 - nx, y, z1 - nz,
      x2 + nx, y, z2 + nz,
      x2 - nx, y, z2 - nz,

      x1 - nx, y, z1 - nz,
      x1 + nx, y, z1 + nz,
      x2 + nx, y, z2 + nz
    );
  }

  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function pointInPolygon(x: number, z: number, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect =
      zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export class NeighborhoodWorld {
  scene: THREE.Scene;
  world: CANNON.World;
  group = new THREE.Group();
  bodies: CANNON.Body[] = [];
  satelliteMesh: THREE.Mesh | null = null;
  satelliteTexture: THREE.Texture | null = null;
  spawn: SpawnTransform;
  proceduralCount = 0;

  constructor(
    scene: THREE.Scene,
    world: CANNON.World,
    data: OsmNeighborhoodData,
    satellite: SatelliteGroundData | null,
    showSatellite: boolean
  ) {
    this.scene = scene;
    this.world = world;
    this.group.name = "NeighborhoodWorld";

    this.buildGround(data.radiusWorld, satellite, showSatellite);
    this.buildAreas(data.parks, 0.02, 0x44754a);
    this.buildAreas(data.water, 0.025, 0x2f6da3);
    this.buildRoads(data);
    this.buildBuildings(data);
    this.buildProceduralHouses(data);
    this.buildParkTrees(data);

    this.spawn = this.findSpawnPoint(data);
    this.scene.add(this.group);
  }

  private buildGround(
    radiusWorld: number,
    satellite: SatelliteGroundData | null,
    showSatellite: boolean
  ) {
    const size = Math.max(radiusWorld * 2.6, 360);

    // Base low-poly ground (mid-grey so dark asphalt roads and pale
    // buildings both read clearly against it from the top-down camera)
    const baseGeo = new THREE.PlaneGeometry(size, size);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x454b53,
      roughness: 0.95,
      metalness: 0
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.rotateX(-Math.PI / 2);
    baseMesh.receiveShadow = true;
    this.group.add(baseMesh);

    if (satellite) {
      this.satelliteTexture = satellite.texture;
      const satGeo = new THREE.PlaneGeometry(satellite.width, satellite.depth);
      const satMat = new THREE.MeshStandardMaterial({
        map: satellite.texture,
        roughness: 0.9,
        metalness: 0
      });
      const satMesh = new THREE.Mesh(satGeo, satMat);
      satMesh.rotateX(-Math.PI / 2);
      satMesh.position.set(satellite.offsetX, 0.01, satellite.offsetZ);
      satMesh.receiveShadow = true;
      satMesh.visible = showSatellite;
      this.satelliteMesh = satMesh;
      this.group.add(satMesh);
    }
  }

  private buildAreas(
    areas: { polygon: Point2D[] }[],
    y: number,
    colorHex: number
  ) {
    const geos: THREE.BufferGeometry[] = [];
    for (const area of areas) {
      const shape = polygonToShape(area.polygon);
      if (!shape) continue;
      try {
        const geo = new THREE.ShapeGeometry(shape);
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, y, 0);
        geos.push(normalizeForMerge(geo));
      } catch {
        // Skip degenerate OSM polygons
      }
    }
    if (geos.length === 0) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;

    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.9,
        metalness: 0,
        side: THREE.DoubleSide
      })
    );
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildRoads(data: OsmNeighborhoodData) {
    const roadGeos: THREE.BufferGeometry[] = [];
    const pathGeos: THREE.BufferGeometry[] = [];

    for (const road of data.roads) {
      const isPath = FOOTWAY_KINDS.has(road.kind);
      const geo = buildRibbonGeometry(
        road.points,
        road.width,
        isPath ? 0.032 : 0.045
      );
      if (!geo) continue;
      if (isPath) pathGeos.push(geo);
      else roadGeos.push(geo);
    }

    if (roadGeos.length > 0) {
      const merged = mergeGeometries(roadGeos, false);
      roadGeos.forEach((g) => g.dispose());
      if (merged) {
        const mesh = new THREE.Mesh(
          merged,
          new THREE.MeshStandardMaterial({
            color: 0x212429,
            roughness: 0.85,
            metalness: 0.05,
            side: THREE.DoubleSide
          })
        );
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }

    if (pathGeos.length > 0) {
      const merged = mergeGeometries(pathGeos, false);
      pathGeos.forEach((g) => g.dispose());
      if (merged) {
        const mesh = new THREE.Mesh(
          merged,
          new THREE.MeshStandardMaterial({
            color: 0x8a8578,
            roughness: 0.9,
            metalness: 0,
            side: THREE.DoubleSide
          })
        );
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
  }

  private buildBuildings(data: OsmNeighborhoodData) {
    const geos: THREE.BufferGeometry[] = [];

    for (const b of data.buildings) {
      const shape = polygonToShape(b.polygon);
      if (!shape) continue;

      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const [x, z] of b.polygon) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }

      const w = maxX - minX;
      const d = maxZ - minZ;
      if (w < 0.4 || d < 0.4) continue;

      try {
        const extrude = new THREE.ExtrudeGeometry(shape, {
          depth: b.height,
          bevelEnabled: false,
          steps: 1
        });
        extrude.rotateX(-Math.PI / 2);
        const norm = normalizeForMerge(extrude);
        const colorHex =
          BUILDING_PALETTE[Math.abs(b.id) % BUILDING_PALETTE.length];
        addVertexColor(norm, colorHex);
        geos.push(norm);

        // Static box collider (slightly inset so tight streets remain drivable)
        const halfW = Math.max(0.25, w * 0.46);
        const halfD = Math.max(0.25, d * 0.46);
        const halfH = Math.max(1, b.height / 2);
        const body = new CANNON.Body({ mass: 0 });
        body.addShape(new CANNON.Box(new CANNON.Vec3(halfW, halfH, halfD)));
        body.position.set((minX + maxX) / 2, halfH, (minZ + maxZ) / 2);
        this.world.addBody(body);
        this.bodies.push(body);
      } catch {
        // Skip invalid OSM building footprints
      }
    }

    if (geos.length === 0) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;

    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.78,
        metalness: 0.05,
        side: THREE.DoubleSide
      })
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // OSM building coverage is patchy in many residential areas (whole
  // streets of houses unmapped). Fill gaps with procedural low-poly houses
  // along residential roads so every neighborhood looks built, while
  // skipping spots already occupied by mapped buildings, parks, or water.
  private buildProceduralHouses(data: OsmNeighborhoodData) {
    const rand = (n: number) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };

    const buildingBoxes = data.buildings.map((b) => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const [x, z] of b.polygon) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      return {
        minX,
        maxX,
        minZ,
        maxZ,
        cx: (minX + maxX) / 2,
        cz: (minZ + maxZ) / 2
      };
    });

    const roadPoints: Point2D[] = [];
    for (const road of data.roads) roadPoints.push(...road.points);

    const placed: { x: number; z: number }[] = [];
    const geos: THREE.BufferGeometry[] = [];
    const maxHouses = 600;
    let counter = 0;

    const isClear = (x: number, z: number): boolean => {
      if (Math.hypot(x, z) > data.radiusWorld * 0.98) return false;
      for (const park of data.parks) {
        if (pointInPolygon(x, z, park.polygon)) return false;
      }
      for (const water of data.water) {
        if (pointInPolygon(x, z, water.polygon)) return false;
      }
      for (const box of buildingBoxes) {
        if (
          x >= box.minX - 1.5 &&
          x <= box.maxX + 1.5 &&
          z >= box.minZ - 1.5 &&
          z <= box.maxZ + 1.5
        ) {
          return false;
        }
        if (Math.hypot(x - box.cx, z - box.cz) < 7) return false;
      }
      // Keep intersections/corners clear
      for (const [px, pz] of roadPoints) {
        if (Math.hypot(x - px, z - pz) < 4.2) return false;
      }
      for (const p of placed) {
        if (Math.hypot(x - p.x, z - p.z) < 6.5) return false;
      }
      return true;
    };

    for (const road of data.roads) {
      if (geos.length >= maxHouses) break;
      if (!HOUSE_KINDS.has(road.kind)) continue;

      for (let i = 0; i < road.points.length - 1; i++) {
        if (geos.length >= maxHouses) break;
        const [x1, z1] = road.points[i];
        const [x2, z2] = road.points[i + 1];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 6) continue;
        const ux = dx / len;
        const uz = dz / len;
        const nx = -uz;
        const nz = ux;
        const yaw = Math.atan2(-dz, dx);
        const step = 7;

        for (let t = 3.5; t < len - 2; t += step) {
          if (geos.length >= maxHouses) break;
          const cx = x1 + ux * t;
          const cz = z1 + uz * t;
          for (const side of [-1, 1]) {
            if (geos.length >= maxHouses) break;
            // Stagger the two sides so houses don't form rigid rows
            const along = t + (side === 1 ? step / 2 : 0);
            if (along > len - 2) continue;
            const px = x1 + ux * along + nx * side * (road.width / 2 + 3.4);
            const pz = z1 + uz * along + nz * side * (road.width / 2 + 3.4);
            if (!isClear(px, pz)) continue;

            counter++;
            const w = 3.6 + rand(counter * 3 + 1) * 1.1; // along-road
            const d = 3.0 + rand(counter * 3 + 2) * 0.8; // depth
            const h = 1.7 + rand(counter * 3 + 3) * 0.9;
            const geo = new THREE.BoxGeometry(w, h, d);
            geo.rotateY(yaw);
            geo.translate(px, h / 2, pz);
            const norm = normalizeForMerge(geo);
            addVertexColor(
              norm,
              HOUSE_PALETTE[Math.floor(rand(counter * 7) * HOUSE_PALETTE.length)]
            );
            geos.push(norm);
            placed.push({ x: px, z: pz });

            const body = new CANNON.Body({ mass: 0 });
            body.addShape(
              new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2))
            );
            body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
            body.position.set(px, h / 2, pz);
            this.world.addBody(body);
            this.bodies.push(body);
          }
        }
      }
    }

    this.proceduralCount = geos.length;
    if (geos.length === 0) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;

    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.85,
        metalness: 0.02,
        side: THREE.DoubleSide
      })
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildParkTrees(data: OsmNeighborhoodData) {
    const positions: [number, number][] = [];
    const maxTrees = 120;

    for (const park of data.parks) {
      if (positions.length >= maxTrees) break;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const [x, z] of park.polygon) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      const step = 9;
      for (let x = minX + 3; x < maxX - 3; x += step) {
        for (let z = minZ + 3; z < maxZ - 3; z += step) {
          if (positions.length >= maxTrees) break;
          if (pointInPolygon(x, z, park.polygon)) {
            positions.push([x, z]);
          }
        }
      }
    }

    if (positions.length === 0) return;

    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 1.4, 5);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x6b4c35,
      flatShading: true
    });
    const canopyGeo = new THREE.ConeGeometry(1.1, 2.8, 6);
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x2f7d44,
      flatShading: true
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, positions.length);
    const canopies = new THREE.InstancedMesh(
      canopyGeo,
      canopyMat,
      positions.length
    );
    canopies.castShadow = true;

    const dummy = new THREE.Object3D();
    positions.forEach(([x, z], i) => {
      const scale = 0.8 + ((i * 37) % 10) * 0.05;
      dummy.position.set(x, 0.7 * scale, z);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 2.4 * scale, z);
      dummy.updateMatrix();
      canopies.setMatrixAt(i, dummy.matrix);
    });
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    this.group.add(trunks, canopies);
  }

  private findSpawnPoint(data: OsmNeighborhoodData): SpawnTransform {
    let bestDistSq = Infinity;
    let best: SpawnTransform | null = null;

    const consider = (roads: OsmNeighborhoodData["roads"]) => {
      for (const road of roads) {
        for (let i = 0; i < road.points.length - 1; i++) {
          const [x1, z1] = road.points[i];
          const [x2, z2] = road.points[i + 1];
          const mx = (x1 + x2) / 2;
          const mz = (z1 + z2) / 2;
          const distSq = mx * mx + mz * mz;
          if (distSq < bestDistSq) {
            bestDistSq = distSq;
            // Car forward is -Z when yaw = 0, so atan2(-dx, -dz) aligns car along segment
            const yaw = Math.atan2(-(x2 - x1), -(z2 - z1));
            best = { x: mx, z: mz, yaw };
          }
        }
      }
    };

    const drivable = data.roads.filter((r) => !FOOTWAY_KINDS.has(r.kind));
    consider(drivable);
    if (!best) consider(data.roads);
    return best ?? { x: 0, z: 0, yaw: 0 };
  }

  setSatelliteVisible(visible: boolean) {
    if (this.satelliteMesh) {
      this.satelliteMesh.visible = visible;
    }
  }

  dispose() {
    this.scene.remove(this.group);
    disposeObject(this.group);
    if (this.satelliteTexture) {
      this.satelliteTexture.dispose();
      this.satelliteTexture = null;
    }
    for (const body of this.bodies) {
      this.world.removeBody(body);
    }
    this.bodies = [];
  }
}
