import {
  faArrowDown,
  faArrowLeft,
  faArrowRight,
  faArrowUp,
  faGripLines,
  faXmark
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import React, { useState } from "react";
import styles from "./Instruction.module.css";

const ROWS: { key: React.ReactNode; label: string }[] = [
  { key: <FontAwesomeIcon icon={faArrowUp} />, label: "Accelerate" },
  { key: <FontAwesomeIcon icon={faArrowDown} />, label: "Brake/Reverse" },
  {
    key: (
      <>
        <FontAwesomeIcon icon={faArrowLeft} />
        <FontAwesomeIcon icon={faArrowRight} />
      </>
    ),
    label: "Steer"
  },
  { key: "SPACE", label: "Handbrake" },
  { key: "↑ + ←→", label: "Power drift" },
  { key: "R", label: "Reset car" },
  { key: "TAB", label: "Change car" },
  { key: "C", label: "Change camera" },
  { key: "N", label: "Day / night" },
  { key: "M", label: "Sound on/off" },
  { key: "1–4", label: "Jump to section" }
];

const Instruction = () => {
  const [hide, setHide] = useState(false);
  return (
    <div className={styles.container}>
      <button
        className={styles.close}
        onClick={() => setHide(!hide)}
        aria-label={hide ? "Show controls" : "Hide controls"}
      >
        <FontAwesomeIcon icon={hide ? faGripLines : faXmark} />
      </button>
      <div className={`${styles.wrapper} ${hide ? styles.hide : ""}`}>
        {ROWS.map(({ key, label }) => (
          <div className={styles.row} key={label}>
            <div>{key}</div>
            <div>{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default Instruction;
