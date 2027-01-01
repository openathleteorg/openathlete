/**
 * For what even the analytics a user accepted must not see. PostHog sends the
 * text of what is clicked unless a parent has the class, and then leaves the
 * area out of recordings as well; Contentsquare has an attribute for those.
 * Dialogs and menus render elsewhere in the page: each needs its own.
 */
export const NO_CAPTURE_CLASS = 'ph-no-capture';
export const NO_CAPTURE = { 'data-cs-mask': '' } as const;
