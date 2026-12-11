import { LAUNCH_PROMOTION } from "../content/launch-promotion";
import shared from "../styles/landing-shared.module.css";
import classes from "./sections.module.css";

export function LaunchPromotionTerms() {
  const { termsId, termsTitle, terms } = LAUNCH_PROMOTION;

  return (
    <section
      id={termsId}
      className={shared.section}
      aria-labelledby={`${termsId}-title`}
      tabIndex={-1}
    >
      <div className={`${shared.sectionInner} ${classes.promotionTerms}`}>
        <h2 id={`${termsId}-title`}>{termsTitle}</h2>
        <ol>
          {terms.map(({ label, text }) => (
            <li key={label}>
              <strong>{label}</strong> {text}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
