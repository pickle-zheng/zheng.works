import React from "react";
import styles from "./LoadingScreen.module.css";

const LoadingScreen = ({
  progress,
  loaded,
  touch
}: {
  progress: number;
  loaded: boolean;
  touch: boolean;
}) => {
  return (
    <div className={`${styles.screen} ${loaded ? styles.hidden : ""}`}>
      <img className={styles.logo} src='/images/logo.png' alt='Zheng Works' />
      <h1 className={styles.title}>Zheng Works</h1>
      <p className={styles.subtitle}>
        A drivable portfolio by Zheng, creative engineer.
      </p>
      <div className={styles.progress} aria-label='Loading'>
        <div
          className={styles.bar}
          style={{ transform: `scaleX(${Math.max(progress, 0.05)})` }}
        />
      </div>
      <p className={styles.hint}>
        {touch
          ? "Use the on-screen pedals to drive."
          : "Drive with the arrow keys or WASD. Press 1–4 to jump between sections."}
      </p>
    </div>
  );
};

export default LoadingScreen;
