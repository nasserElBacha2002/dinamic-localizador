import {
  HERO_MOBILE_DASHBOARD_IMAGE,
  heroMobileDashboardWebpSrcSet,
} from "../content/hero-dashboard-image";
import classes from "./sections.module.css";

type HeroDashboardStillProps = {
  className?: string;
};

export function HeroDashboardStill({ className }: HeroDashboardStillProps) {
  const { alt, width, height, basePath } = HERO_MOBILE_DASHBOARD_IMAGE;
  const webpSrcSet = heroMobileDashboardWebpSrcSet();

  return (
    <picture
      className={[classes.heroDashboardStill, className].filter(Boolean).join(" ")}
      data-testid="hero-mobile-dashboard-still"
    >
      <source
        type="image/avif"
        srcSet={`${basePath}-780.avif`}
        sizes="(max-width: 768px) 100vw, 0px"
      />
      <source type="image/webp" srcSet={webpSrcSet} sizes="(max-width: 768px) 100vw, 0px" />
      <img
        src={`${basePath}-780.webp`}
        alt={alt}
        width={width}
        height={height}
        decoding="async"
        fetchPriority="high"
        loading="eager"
      />
    </picture>
  );
}
