import React from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBriefcase,
  faCamera,
  faCar,
  faFutbol,
  faGem,
  faHouse,
  faLaptopCode,
  faMoon,
  faSun,
  faUsers,
  faVideo,
  faVolumeHigh,
  faVolumeXmark,
  IconDefinition
} from "@fortawesome/free-solid-svg-icons";
import { SectionId, SECTIONS } from "../../utils/portfolioData";
import { PoolSettings } from "../../utils/PortfolioPool";
import styles from "./Hud.module.css";

const SECTION_ICONS: Record<SectionId, IconDefinition> = {
  home: faHouse,
  experience: faBriefcase,
  projects: faLaptopCode,
  playground: faFutbol
};

const Hud = ({
  speed,
  gear,
  collected,
  total,
  goals,
  peers,
  settings,
  compact,
  onTravel,
  onToggleCamera,
  onToggleNight,
  onToggleMute,
  onNextCar
}: {
  speed: number;
  gear: string;
  collected: number;
  total: number;
  goals: number;
  peers: number;
  settings: PoolSettings;
  compact: boolean;
  onTravel: (id: SectionId) => void;
  onToggleCamera: () => void;
  onToggleNight: () => void;
  onToggleMute: () => void;
  onNextCar: () => void;
}) => {
  return (
    <>
      <nav
        className={`${styles.nav} ${compact ? styles.navCompact : ""}`}
        aria-label='Jump to section'
      >
        {SECTIONS.map((section) => (
          <button
            key={section.id}
            className={styles.navButton}
            onClick={() => onTravel(section.id)}
            title={`${section.label} (${section.key})`}
          >
            <FontAwesomeIcon icon={SECTION_ICONS[section.id]} />
            {!compact && <span>{section.label}</span>}
          </button>
        ))}
      </nav>

      <div className={`${styles.toggles} ${compact ? styles.togglesCompact : ""}`}>
        <button
          className={styles.iconButton}
          onClick={onToggleCamera}
          title='Change camera (C)'
          aria-label='Change camera'
        >
          <FontAwesomeIcon icon={settings.chaseCam ? faCamera : faVideo} />
        </button>
        <button
          className={styles.iconButton}
          onClick={onToggleNight}
          title='Day / night (N)'
          aria-label='Toggle day and night'
        >
          <FontAwesomeIcon icon={settings.night ? faSun : faMoon} />
        </button>
        <button
          className={styles.iconButton}
          onClick={onToggleMute}
          title='Sound (M)'
          aria-label={settings.muted ? "Unmute" : "Mute"}
        >
          <FontAwesomeIcon
            icon={settings.muted ? faVolumeXmark : faVolumeHigh}
          />
        </button>
        <button
          className={styles.iconButton}
          onClick={onNextCar}
          title='Change car (TAB)'
          aria-label='Change car'
        >
          <FontAwesomeIcon icon={faCar} />
        </button>
      </div>

      <div className={`${styles.stats} ${compact ? styles.statsCompact : ""}`}>
        <div className={styles.speed}>
          <span className={styles.speedValue}>{speed}</span>
          <span className={styles.speedUnit}>km/h</span>
          <span className={styles.gear} title='Current gear'>
            {gear}
          </span>
        </div>
        <div className={styles.counters}>
          <span title='Gems found'>
            <FontAwesomeIcon icon={faGem} /> {collected}/{total}
          </span>
          <span title='Goals scored'>
            <FontAwesomeIcon icon={faFutbol} /> {goals}
          </span>
          {peers > 0 && (
            <span title='Drivers online'>
              <FontAwesomeIcon icon={faUsers} /> {peers + 1}
            </span>
          )}
        </div>
      </div>
    </>
  );
};

export default Hud;
