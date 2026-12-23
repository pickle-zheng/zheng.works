import React from "react";
import { GROUND_SIZE, SectionId, SECTIONS } from "../../utils/portfolioData";
import styles from "./MiniMap.module.css";

// The ground texture is drawn with image-up = world +z and image-right = world -x.
const toMap = (x: number, z: number) => ({
  left: `${(0.5 - x / GROUND_SIZE) * 100}%`,
  top: `${(0.5 - z / GROUND_SIZE) * 100}%`
});

const MiniMap = ({
  car,
  onTravel
}: {
  car: { x: number; z: number; yaw: number };
  onTravel: (id: SectionId) => void;
}) => (
  <div className={styles.container} aria-label='Map'>
    {SECTIONS.filter((s) => s.id !== "home").map((section) => (
      <button
        key={section.id}
        className={styles.marker}
        style={toMap(section.x, section.z)}
        onClick={() => onTravel(section.id)}
        title={`Go to ${section.label}`}
      >
        {section.label}
      </button>
    ))}
    <span
      className={styles.car}
      style={{
        ...toMap(car.x, car.z),
        transform: `translate(-50%, -50%) rotate(${Math.PI - car.yaw}rad)`
      }}
    />
  </div>
);

export default MiniMap;
