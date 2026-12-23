import type { NextPage } from "next";
import Head from "next/head";
import Script from "next/script";
import { useEffect } from "react";
import Canvas from "../components/Canvas/Canvas";
import styles from "./portfolio.module.css";
import { Analytics } from "@vercel/analytics/react";

const Home: NextPage = () => {
  useEffect(() => {
    const resizeHandler = () => {
      const vh = window.innerHeight * 0.01;
      document.documentElement.style.setProperty("--vh", `${vh}px`);
    };
    resizeHandler();
    window.addEventListener("resize", resizeHandler);
    return () => window.removeEventListener("resize", resizeHandler);
  }, []);

  return (
    <div className={styles.container}>
      <Head>
        <title>zz</title>
        <meta property='og:title' content='Game - Zheng Works' key='title' />
        <meta
          name='viewport'
          content='width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover'
        />
      </Head>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=G-D3MKH4NHZ0`}
        strategy='afterInteractive'
      />
      <Script id='gtag-init' strategy='afterInteractive'>
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());

          gtag('config', 'G-D3MKH4NHZ0');
        `}
      </Script>
      <Canvas />
      <Analytics />
    </div>
  );
};

export default Home;
