import { OPERATIONS_SUMMARY_CONTENT } from "../content/landing-content";
import shared from "../styles/landing-shared.module.css";
import { OperationsSummaryDashboard } from "./operations/OperationsSummaryDashboard";
import classes from "./sections.module.css";

export function OperationsSummary() {
  return (
    <div
      id="operations-today"
      className={`${classes.operationsToday} ${shared.centered}`}
      data-testid="operations-summary-section"
    >
      <div className={classes.operationsTodayIntro}>
        <h3 className={`${shared.title} ${classes.operationsTodayTitle}`}>
          {OPERATIONS_SUMMARY_CONTENT.title}
        </h3>
        <p className={classes.operationsTodayLead}>
          {OPERATIONS_SUMMARY_CONTENT.lead}
        </p>
      </div>
      <OperationsSummaryDashboard />
    </div>
  );
}
