import React, { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBriefcase,
  faCamera,
  faCar,
  faFutbol,
  faGem,
  faHouse,
  faLaptopCode,
  faLocationCrosshairs,
  faMagnifyingGlass,
  faMoon,
  faSatellite,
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
  neighborhoodLoading,
  onTravel,
  onToggleCamera,
  onToggleNight,
  onToggleMute,
  onNextCar,
  onEnterNeighborhood,
  onExitNeighborhood,
  onSearchLocation,
  onToggleSatellite
}: {
  speed: number;
  gear: string;
  collected: number;
  total: number;
  goals: number;
  peers: number;
  settings: PoolSettings;
  compact: boolean;
  neighborhoodLoading: boolean;
  onTravel: (id: SectionId) => void;
  onToggleCamera: () => void;
  onToggleNight: () => void;
  onToggleMute: () => void;
  onNextCar: () => void;
  onEnterNeighborhood: () => void;
  onExitNeighborhood: () => void;
  onSearchLocation: (query: string) => void;
  onToggleSatellite: () => void;
}) => {
  const [query, setQuery] = useState("");
  const isNeighborhood = settings.worldMode === "neighborhood";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || neighborhoodLoading) return;
    onSearchLocation(query);
  };

  return (
    <>
      <nav
        className={`${styles.nav} ${compact ? styles.navCompact : ""}`}
        aria-label={
          isNeighborhood ? "Neighborhood controls" : "Jump to section"
        }
      >
        {isNeighborhood ? (
          <>
            <form className={styles.searchForm} onSubmit={handleSubmit}>
              <input
                className={styles.searchInput}
                type='text'
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder='Search city or street...'
                disabled={neighborhoodLoading}
                aria-label='Search city or street'
              />
              <button
                type='submit'
                className={styles.navButton}
                disabled={neighborhoodLoading}
                title='Go to location'
              >
                <FontAwesomeIcon icon={faMagnifyingGlass} />
              </button>
            </form>
            <button
              className={styles.navButton}
              onClick={onEnterNeighborhood}
              disabled={neighborhoodLoading}
              title='Use my current location'
            >
              <FontAwesomeIcon icon={faLocationCrosshairs} />
              {!compact && <span>My Location</span>}
            </button>
            <button
              className={`${styles.navButton} ${
                settings.satelliteGround ? styles.navButtonActive : ""
              }`}
              onClick={onToggleSatellite}
              title='Toggle satellite ground'
            >
              <FontAwesomeIcon icon={faSatellite} />
              {!compact && <span>Satellite</span>}
            </button>
            <button
              className={`${styles.navButton} ${styles.navButtonAccent}`}
              onClick={onExitNeighborhood}
              title='Back to Portfolio World'
            >
              <FontAwesomeIcon icon={faHouse} />
              {!compact && <span>Portfolio</span>}
            </button>
          </>
        ) : (
          <>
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
            <button
              className={`${styles.navButton} ${styles.navButtonAccent}`}
              onClick={onEnterNeighborhood}
              disabled={neighborhoodLoading}
              title='Drive around your neighborhood'
            >
              <FontAwesomeIcon icon={faLocationCrosshairs} />
              {!compact && (
                <span>
                  {neighborhoodLoading ? "Loading..." : "My Neighborhood"}
                </span>
              )}
            </button>
          </>
        )}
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
        {(!isNeighborhood || peers > 0) && (
          <div className={styles.counters}>
            {!isNeighborhood && (
              <>
                <span title='Gems found'>
                  <FontAwesomeIcon icon={faGem} /> {collected}/{total}
                </span>
                <span title='Goals scored'>
                  <FontAwesomeIcon icon={faFutbol} /> {goals}
                </span>
              </>
            )}
            {peers > 0 && (
              <span title='Drivers online'>
                <FontAwesomeIcon icon={faUsers} /> {peers + 1}
              </span>
            )}
          </div>
        )}
      </div>
    </>
  );
};

export default Hud;
