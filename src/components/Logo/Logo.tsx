import React from "react";
import styles from "./Logo.module.css";

const Logo = () => {
  return (
    <div className={styles.container}>
      <img src='/images/logo.png' alt='Zheng Works' />
    </div>
  );
};

export default Logo;
