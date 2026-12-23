import React from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowDown,
  faArrowLeft,
  faArrowRight,
  faArrowUp,
  IconDefinition
} from "@fortawesome/free-solid-svg-icons";
import styles from "./TouchControls.module.css";

const Pad = ({
  icon,
  label,
  onChange
}: {
  icon: IconDefinition;
  label: string;
  onChange: (pressed: boolean) => void;
}) => (
  <button
    className={styles.pad}
    aria-label={label}
    onPointerDown={(e) => {
      onChange(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
    }}
    onPointerUp={() => onChange(false)}
    onPointerCancel={() => onChange(false)}
    onContextMenu={(e) => e.preventDefault()}
  >
    <FontAwesomeIcon icon={icon} />
  </button>
);

const TouchControls = ({
  onKey
}: {
  onKey: (key: string, pressed: boolean) => void;
}) => (
  <>
    <div className={`${styles.group} ${styles.left}`}>
      <Pad
        icon={faArrowLeft}
        label='Steer left'
        onChange={(p) => onKey("ArrowLeft", p)}
      />
      <Pad
        icon={faArrowRight}
        label='Steer right'
        onChange={(p) => onKey("ArrowRight", p)}
      />
    </div>
    <div className={`${styles.group} ${styles.right}`}>
      <Pad
        icon={faArrowDown}
        label='Brake and reverse'
        onChange={(p) => onKey("ArrowDown", p)}
      />
      <Pad
        icon={faArrowUp}
        label='Accelerate'
        onChange={(p) => onKey("ArrowUp", p)}
      />
    </div>
  </>
);

export default TouchControls;
