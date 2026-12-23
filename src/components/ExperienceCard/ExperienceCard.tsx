import React, { useState } from "react";
import { Experience } from "../../utils/portfolioData";
import styles from "./ExperienceCard.module.css";

const ExperienceCard = ({
  experience,
  compact
}: {
  experience: Experience | null;
  compact: boolean;
}) => {
  // Keep the last experience rendered while the card animates out.
  const [shown, setShown] = useState<Experience | null>(experience);
  if (experience && experience !== shown) setShown(experience);

  return (
    <aside
      className={`${styles.card} ${compact ? styles.compact : ""} ${
        experience ? styles.visible : ""
      }`}
      aria-live='polite'
      aria-hidden={!experience}
    >
      {shown && (
        <>
          <p className={styles.meta}>
            {shown.location} · {shown.period}
          </p>
          <h2 className={styles.company}>{shown.company}</h2>
          <p className={styles.role}>{shown.role}</p>
          <p className={styles.summary}>{shown.summary}</p>
          {shown.about && !compact && (
            <p className={styles.about}>
              <strong>About {shown.company}:</strong> {shown.about}
            </p>
          )}
        </>
      )}
    </aside>
  );
};

export default ExperienceCard;
