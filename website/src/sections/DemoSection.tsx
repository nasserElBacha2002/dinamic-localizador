import { DEMO_CTA_LABEL } from "../content/landing-content";
import { SECURITY_PRIVATE_PATH } from "../content/home-faq-content";
import { DemoRequestForm } from "../components/DemoRequestForm";
import { WhatsAppContactLink } from "../components/WhatsAppContactLink";
import { CLEANING_LANDING_SEO } from "../content/cleaning-landing-content";
import shared from "../styles/landing-shared.module.css";
import classes from "./sections.module.css";

const INDUSTRY_TAGS = [
  { id: "limpieza", label: "Limpieza", href: CLEANING_LANDING_SEO.pathname },
  { id: "facility", label: "Facility" },
  { id: "seguridad", label: "Seguridad privada", href: SECURITY_PRIVATE_PATH },
  { id: "servicios", label: "Servicios tercerizados" },
  { id: "equipos", label: "Equipos distribuidos" },
] as const;

const VALUE_POINTS = [
  "Control por servicio",
  "Alertas y reemplazos",
  "Seguimiento del día en el tablero",
] as const;

export function DemoSection() {
  return (
    <section id="solicitar-demo" className={`${shared.section} ${classes.demoSection}`} aria-labelledby="demo-title">
      <div className={shared.sectionInner}>
        <div className={classes.demoLayout}>
          <div className={classes.demoMessaging}>
            <p className={classes.demoBrandEyebrow}>Dinamic Operations</p>
            <h2 id="demo-title" className={classes.demoHeadline}>
              Menos tiempo coordinando.
              <br />
              Más servicios bajo control.
            </h2>
            <p className={classes.demoAudienceLine}>
              Hecho para operaciones que no pasan en una sola oficina.
            </p>
            <ul className={classes.demoIndustryTags}>
              {INDUSTRY_TAGS.map((tag) => (
                <li key={tag.id}>
                  {"href" in tag && tag.href ? (
                    <a className={classes.demoIndustryTagLink} href={tag.href}>
                      {tag.label}
                    </a>
                  ) : (
                    tag.label
                  )}
                </li>
              ))}
            </ul>
            <ul className={classes.demoValueList}>
              {VALUE_POINTS.map((point) => (
                <li key={point}>✓ {point}</li>
              ))}
            </ul>
          </div>
          <div className={classes.demoFormColumn}>
            <p className={classes.demoFormEyebrow}>{DEMO_CTA_LABEL}</p>
            <p className={classes.demoFormLead}>
              Contanos sobre tu operación. Te mostramos cómo planificar, detectar y resolver en Dinamic
              Operations.
            </p>
            <div className={classes.demoCard}>
              <DemoRequestForm />
            </div>
            <p className={classes.demoFormLead}>
              <WhatsAppContactLink location="contact" className={classes.heroTextLink} />
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
