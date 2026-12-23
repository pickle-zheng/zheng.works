import * as THREE from "three";
import { joinRoom, MessageAction, Room } from "trystero";
import { CarType, CAR_TYPES, RemoteCar } from "./Car";

export type PeerState = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  carType: CarType;
  joinedAt?: number;
};

export type BallState = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  touchTime: number;
};

const BROADCAST_INTERVAL_MS = 60;

export class Multiplayer {
  private room: Room | null = null;
  private stateAction: MessageAction<PeerState> | null = null;
  private ballAction: MessageAction<BallState> | null = null;
  private peerIds = new Set<string>();
  private remoteCars = new Map<string, RemoteCar>();
  private lastBroadcast = 0;
  private lastBallBroadcast = 0;
  private lastState: PeerState | null = null;
  private lastBallState: BallState | null = null;
  private scene: THREE.Scene;
  private loaderManager: THREE.LoadingManager;
  private onPeersChange?: (count: number) => void;
  private onBallState?: (state: BallState) => void;
  private onPeerState?: (
    state: PeerState,
    takenCarTypes: Set<CarType>
  ) => void;

  constructor(
    scene: THREE.Scene,
    loaderManager: THREE.LoadingManager,
    {
      onPeersChange,
      onBallState,
      onPeerState
    }: {
      onPeersChange?: (count: number) => void;
      onBallState?: (state: BallState) => void;
      onPeerState?: (state: PeerState, takenCarTypes: Set<CarType>) => void;
    } = {}
  ) {
    this.scene = scene;
    this.loaderManager = loaderManager;
    this.onPeersChange = onPeersChange;
    this.onBallState = onBallState;
    this.onPeerState = onPeerState;

    if (
      typeof window === "undefined" ||
      typeof RTCPeerConnection === "undefined"
    ) {
      return;
    }

    try {
      const room = joinRoom({ appId: "zheng-works-portfolio" }, "main-world");
      this.room = room;

      const stateAction = room.makeAction<PeerState>("state");
      const ballAction = room.makeAction<BallState>("ball");
      this.stateAction = stateAction;
      this.ballAction = ballAction;

      room.onPeerJoin(({ peerId }) => {
        this.peerIds.add(peerId);
        this.onPeersChange?.(this.peerIds.size);
        if (this.lastState) {
          stateAction.send(this.lastState, { target: peerId }).catch(() => {});
        }
        if (this.lastBallState) {
          ballAction
            .send(this.lastBallState, { target: peerId })
            .catch(() => {});
        }
      });

      room.onPeerLeave(({ peerId }) => {
        this.peerIds.delete(peerId);
        this.removePeer(peerId);
        this.onPeersChange?.(this.peerIds.size);
      });

      stateAction.onMessage((data, { peerId }) => {
        if (!data || !CAR_TYPES.includes(data.carType)) return;
        const existing = this.remoteCars.get(peerId);
        if (existing && existing.carType === data.carType) {
          existing.setTarget(data.x, data.y, data.z, data.yaw);
        } else {
          existing?.dispose();
          this.remoteCars.set(
            peerId,
            new RemoteCar(
              this.scene,
              data.carType,
              this.loaderManager,
              data.x,
              data.y,
              data.z,
              data.yaw
            )
          );
        }
        const taken = new Set<CarType>();
        this.remoteCars.forEach((car) => taken.add(car.carType));
        this.onPeerState?.(data, taken);
      });

      ballAction.onMessage((data) => {
        if (!data || typeof data.touchTime !== "number") return;
        this.lastBallState = data;
        this.onBallState?.(data);
      });
    } catch {
      // WebRTC or signaling unavailable — run solo silently.
    }
  }

  broadcast(state: PeerState, now: number) {
    this.lastState = state;
    if (!this.stateAction || this.peerIds.size === 0) return;
    if (now - this.lastBroadcast < BROADCAST_INTERVAL_MS) return;
    this.lastBroadcast = now;
    this.stateAction.send(state).catch(() => {});
  }

  broadcastBall(state: BallState, now: number, force = false) {
    this.lastBallState = state;
    if (!this.ballAction || this.peerIds.size === 0) return;
    if (!force && now - this.lastBallBroadcast < BROADCAST_INTERVAL_MS) return;
    this.lastBallBroadcast = now;
    this.ballAction.send(state).catch(() => {});
  }

  update(delta: number) {
    this.remoteCars.forEach((car) => car.update(delta));
  }

  private removePeer(peerId: string) {
    const car = this.remoteCars.get(peerId);
    if (car) {
      car.dispose();
      this.remoteCars.delete(peerId);
    }
  }

  dispose() {
    this.remoteCars.forEach((car) => car.dispose());
    this.remoteCars.clear();
    this.peerIds.clear();
    this.room?.leave();
    this.room = null;
    this.stateAction = null;
    this.ballAction = null;
  }
}
