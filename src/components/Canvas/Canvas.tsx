import React, { useCallback, useEffect, useRef, useState } from "react";
import { PoolSettings, PortfolioPool } from "../../utils/PortfolioPool";
import { searchLocation } from "../../utils/OsmMapData";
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
  const [neighborhoodLoading, setNeighborhoodLoading] = useState(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(null), 3200);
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

  const loadNeighborhoodAt = useCallback(
    async (lat: number, lon: number, label?: string) => {
      if (!poolRef.current) return;
      setNeighborhoodLoading(true);
      showToast(
        label ? `Building ${label}...` : "Building your neighborhood..."
      );
      try {
        const stats = await poolRef.current.enterNeighborhood(lat, lon);
        if (stats) {
          showToast(
            `${stats.buildings} buildings · ${stats.roads} roads loaded`
          );
        } else {
          showToast(
            label ? `Driving in ${label}` : "Welcome to your neighborhood!"
          );
        }
      } catch {
        showToast("Could not load map data — try another area");
      } finally {
        setNeighborhoodLoading(false);
      }
    },
    [showToast]
  );

  const handleEnterNeighborhood = useCallback(() => {
    if (neighborhoodLoading) return;
    if (!navigator.geolocation) {
      loadNeighborhoodAt(37.7749, -122.4194, "San Francisco");
      return;
    }
    setNeighborhoodLoading(true);
    showToast("Finding your location...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        loadNeighborhoodAt(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        loadNeighborhoodAt(37.7749, -122.4194, "San Francisco");
      },
      { timeout: 8000, maximumAge: 60_000 }
    );
  }, [loadNeighborhoodAt, neighborhoodLoading, showToast]);

  const handleSearchLocation = useCallback(
    async (query: string) => {
      if (neighborhoodLoading) return;
      setNeighborhoodLoading(true);
      showToast(`Searching "${query}"...`);
      try {
        const results = await searchLocation(query);
        if (results.length === 0) {
          showToast("Location not found");
          setNeighborhoodLoading(false);
          return;
        }
        const first = results[0];
        const shortLabel = first.label.split(",")[0];
        await loadNeighborhoodAt(first.lat, first.lon, shortLabel);
      } catch {
        showToast("Search failed — please try again");
        setNeighborhoodLoading(false);
      }
    },
    [loadNeighborhoodAt, neighborhoodLoading, showToast]
  );

  const handleExitNeighborhood = useCallback(() => {
    poolRef.current?.exitNeighborhood();
    showToast("Back in Portfolio World");
  }, [showToast]);

  const experience = EXPERIENCES.find((e) => e.id === nearby) ?? null;
  const compact = touch === true;
  const isNeighborhood = settings?.worldMode === "neighborhood";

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
          {!compact && !isNeighborhood && (
            <MiniMap car={car} onTravel={travel} />
          )}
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
            neighborhoodLoading={neighborhoodLoading}
            onTravel={travel}
            onToggleCamera={() => poolRef.current?.toggleCamera()}
            onToggleNight={() => poolRef.current?.toggleNight()}
            onToggleMute={() => poolRef.current?.toggleMute()}
            onNextCar={() => poolRef.current?.nextCar()}
            onEnterNeighborhood={handleEnterNeighborhood}
            onExitNeighborhood={handleExitNeighborhood}
            onSearchLocation={handleSearchLocation}
            onToggleSatellite={() => poolRef.current?.toggleSatelliteGround()}
          />
          {!isNeighborhood && (
            <ExperienceCard experience={experience} compact={compact} />
          )}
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
