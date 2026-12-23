import React, { useEffect } from "react";
import styles from "./LoadingScreen.module.css";

const LoadingScreen = ({
  progress,
  loaded,
  started,
  touch,
  onStart
}: {
  progress: number;
  loaded: boolean;
  started: boolean;
  touch: boolean;
  onStart: () => void;
}) => {
  useEffect(() => {
    if (!loaded || started) return;
    const start = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") onStart();
    };
    window.addEventListener("keydown", start);
    return () => window.removeEventListener("keydown", start);
  }, [loaded, started, onStart]);

  return (
    <div className={`${styles.screen} ${started ? styles.hidden : ""}`}>
      <img className={styles.logo} src='/images/logo.png' alt='Zheng Works' />
      <h1 className={styles.title}>Zheng Works</h1>
      <p className={styles.subtitle}>
        A drivable portfolio by Zheng, creative engineer.
      </p>
      {loaded ? (
        <button className={styles.start} onClick={onStart} autoFocus>
          Start driving
        </button>
      ) : (
        <div className={styles.progress} aria-label='Loading'>
          <div
            className={styles.bar}
            style={{ transform: `scaleX(${Math.max(progress, 0.05)})` }}
          />
        </div>
      )}
      <p className={styles.hint}>
        {touch
          ? "Use the on-screen pedals to drive."
          : "Drive with the arrow keys or WASD. Press 1–4 to jump between sections."}
      </p>
    </div>
  );
};

export default LoadingScreen;
