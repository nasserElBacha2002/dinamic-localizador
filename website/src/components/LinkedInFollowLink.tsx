import {
  LINKEDIN_COMPANY_URL,
  LINKEDIN_FOLLOW_LABEL,
  LINKEDIN_ICON_PATH,
} from "../content/linkedin-follow";

type LinkedInFollowLinkProps = {
  className: string;
};

export function LinkedInFollowLink({ className }: LinkedInFollowLinkProps) {
  return (
    <a
      className={className}
      href={LINKEDIN_COMPANY_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={LINKEDIN_FOLLOW_LABEL}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <path fill="currentColor" d={LINKEDIN_ICON_PATH} />
      </svg>
      {LINKEDIN_FOLLOW_LABEL}
    </a>
  );
}
