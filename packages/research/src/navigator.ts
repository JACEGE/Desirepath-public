export type Link = { url: string; text: string };

export type Visit = {
  page: { url: string; title: string; text: string };
  links: Link[];
  success: boolean;
  reason: string;
  /** The site refused automated access or showed a captcha; it is not worked around. */
  blocked: boolean;
};

export interface Navigator {
  /** Opens `url` and, with a goal, navigates from there. Returns where it ended. */
  visit(request: { url: string; goal?: string; signal: AbortSignal }): Promise<Visit>;
}
