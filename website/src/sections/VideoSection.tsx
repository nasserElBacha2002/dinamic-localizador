import { useCallback, useEffect, useRef, useState } from "react";
import { RevealOnView } from "../components/RevealOnView";
import { SectionCtaBand } from "../components/SectionCtaBand";
import { LANDING_MOBILE_MEDIA_QUERY } from "../constants/responsive";
import { DEMO_CTA_LABEL, PRODUCT_VIDEO } from "../content/landing-content";
import { useMediaQuery } from "../hooks/useMediaQuery";
import shared from "../styles/landing-shared.module.css";
import classes from "./sections.module.css";

const MOBILE_VIDEO_QUERY = "(max-width: 768px)";

function dataSaverEnabled(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

function attachVideoSource(video: HTMLVideoElement): void {
  if (video.hasAttribute("src")) return;

  const mobile = window.matchMedia(MOBILE_VIDEO_QUERY).matches;
  video.src = mobile || dataSaverEnabled() ? PRODUCT_VIDEO.mobileSrc : PRODUCT_VIDEO.desktopSrc;
}

type VideoSectionProps = {
  /** Oculta la banda con CTA demo en viewport móvil (home DIN-749). */
  hideDemoCtaOnMobile?: boolean;
};

export function VideoSection({ hideDemoCtaOnMobile = false }: VideoSectionProps) {
  const isMobile = useMediaQuery(LANDING_MOBILE_MEDIA_QUERY);
  const showDemoCtaBand = !hideDemoCtaOnMobile || !isMobile;
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const frame = frameRef.current;
    const video = videoRef.current;
    if (!frame || !video || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) {
          if (!video.paused) video.pause();
          return;
        }

        attachVideoSource(video);
        const canAutoplay =
          !window.matchMedia(MOBILE_VIDEO_QUERY).matches &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
          !dataSaverEnabled();

        if (canAutoplay && video.muted && video.paused) {
          void video.play().catch(() => undefined);
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const play = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    attachVideoSource(video);
    void video.play().catch(() => undefined);
  }, []);

  const unmute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    video.muted = false;
    setMuted(false);
    void video.play().catch(() => undefined);
  }, []);

  return (
    <RevealOnView
      as="section"
      id="como-funciona"
      className={`${shared.section} ${classes.videoSection} ${shared.centered}`}
      aria-labelledby="video-title"
    >
      <div className={shared.sectionInner}>
        <h2 id="video-title" className={classes.videoSectionTitle}>
          <span>PLANIFICÁ</span>
          <span className={classes.videoSectionSep} aria-hidden="true"> · </span>
          <span>DETECTÁ</span>
          <span className={classes.videoSectionSep} aria-hidden="true"> · </span>
          <span>RESOLVÉ</span>
        </h2>
        <p className={classes.videoSectionLead}>
          Mirá cómo Dinamic Operations convierte lo que pasa en la operación en acciones concretas.
        </p>
        <div ref={frameRef} className={classes.videoFrame} role="group" aria-label={PRODUCT_VIDEO.title}>
          <video
            ref={videoRef}
            className={classes.videoElement}
            poster={PRODUCT_VIDEO.poster}
            width={PRODUCT_VIDEO.width}
            height={PRODUCT_VIDEO.height}
            preload="none"
            playsInline
            muted
            loop
            controls={!muted}
            onPlaying={() => setHasPlayed(true)}
            onPause={() => setHasPlayed(false)}
            data-testid="product-video"
            aria-label={PRODUCT_VIDEO.title}
          />
          {!hasPlayed && muted ? (
            <div className={classes.videoOverlay}>
              <button type="button" className={classes.videoPlay} aria-label="Reproducir video demostrativo" onClick={play}>
                ▶
              </button>
            </div>
          ) : null}
          {muted && hasPlayed ? (
            <button type="button" className={classes.videoUnmute} onClick={unmute} aria-label="Activar sonido del video">
              Activar sonido
            </button>
          ) : null}
        </div>
        {showDemoCtaBand ? (
          <SectionCtaBand
            testId="cta-post-video"
            tone="dark"
            title="¿Querés verlo aplicado a tu operación?"
            description="Conocé las herramientas de Dinamic Operations para gestionar tus servicios, equipos y ubicaciones."
            primary={{
              label: DEMO_CTA_LABEL,
              href: "#solicitar-demo",
              trackLocation: "post_video",
            }}
            secondary={{
              label: "Ver situaciones reales",
              href: "#situaciones",
              trackLocation: "post_video",
              trackEvent: "how_it_works",
            }}
          />
        ) : null}
      </div>
    </RevealOnView>
  );
}
