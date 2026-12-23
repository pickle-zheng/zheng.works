import React, { useCallback, useEffect, useRef, useState } from "react";
import { PoolSettings, PortfolioPool } from "../../utils/PortfolioPool";
import { EXPERIENCES, SectionId } from "../../utils/portfolioData";
import LoadingScreen from "../LoadingScreen/LoadingScreen";
import Hud from "../Hud/Hud";
import ExperienceCard from "../ExperienceCard/ExperienceCard";
import TouchControls from "../TouchControls/TouchControls";
import MiniMap from "../MiniMap/MiniMap";
import Instruction from "../Instruction/Instruction";
import Logo from "../Logo/Logo";
import styles from "./Canvas.module.css";

const detectTouch = () =>
  window.matchMedia("(pointer: coarse)").matches ||
  window.matchMedia("(max-width: 768px)").matches;

const Canvas = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const poolRef = useRef<PortfolioPool | null>(null);

  const [touch, setTouch] = useState<boolean | null>(null);
  const [progress, setProgress] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [started, setStarted] = useState(false);
  const [speed, setSpeed] = useState(0);
  const [gear, setGear] = useState("1");
  const [nearby, setNearby] = useState<string | null>(null);
  const [goals, setGoals] = useState(0);
  const [collected, setCollected] = useState({ count: 0, total: 0 });
  const [car, setCar] = useState({ x: 0, z: 0, yaw: 0 });
  const [settings, setSettings] = useState<PoolSettings | null>(null);
  const [peers, setPeers] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(null), 1800);
    return () => clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (!canvasRef.current) return;
    const isTouch = detectTouch();
    setTouch(isTouch);
    const pool = new PortfolioPool(canvasRef.current, {
      lowPower: isTouch,
      callbacks: {
        onProgress: setProgress,
        onLoaded: () => setLoaded(true),
        onSpeed: setSpeed,
        onGear: setGear,
        onNearbyExperience: setNearby,
        onGoal: (count) => {
          setGoals(count);
          showToast("GOAL! ⚽");
        },
        onCollect: (count, total) => {
          setCollected({ count, total });
          if (count === 0) return;
          showToast(
            count === total
              ? "You found every gem! 🏆"
              : `Gem ${count} of ${total} found 💎`
          );
        },
        onCarMove: (x, z, yaw) => setCar({ x, z, yaw }),
        onSettings: setSettings,
        onPeersChange: setPeers
      }
    });
    poolRef.current = pool;
    return () => {
      pool.dispose();
      poolRef.current = null;
    };
  }, [showToast]);

  const start = useCallback(() => {
    poolRef.current?.unlockAudio();
    setStarted(true);
  }, []);

  const travel = useCallback((id: SectionId) => {
    poolRef.current?.travelTo(id);
  }, []);

  const experience = EXPERIENCES.find((e) => e.id === nearby) ?? null;
  const compact = touch === true;

  return (
    <div className={styles.canvasWrapper}>
      <canvas ref={canvasRef} />
      <LoadingScreen
        progress={progress}
        loaded={loaded}
        started={started}
        touch={compact}
        onStart={start}
      />
      {started && settings && (
        <>
          {!compact && <MiniMap car={car} onTravel={travel} />}
          {!compact && <Instruction />}
          <Hud
            speed={speed}
            gear={gear}
            collected={collected.count}
            total={collected.total}
            goals={goals}
            peers={peers}
            settings={settings}
            compact={compact}
            onTravel={travel}
            onToggleCamera={() => poolRef.current?.toggleCamera()}
            onToggleNight={() => poolRef.current?.toggleNight()}
            onToggleMute={() => poolRef.current?.toggleMute()}
            onNextCar={() => poolRef.current?.nextCar()}
          />
          <ExperienceCard experience={experience} compact={compact} />
          {compact && (
            <TouchControls
              onKey={(key, pressed) =>
                poolRef.current?.setVirtualKey(key, pressed)
              }
            />
          )}
          <div
            className={`${styles.toast} ${toast ? styles.toastVisible : ""}`}
            role='status'
          >
            {toast}
          </div>
          {!compact && <Logo />}
        </>
      )}
    </div>
  );
};

export default Canvas;
