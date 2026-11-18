// ─────────────────────────────────────────────────────────────
// AN ERROR MEANT FOR THE USER
// E.g. "Cookie: only 2 left in stock." — shown as a red toast.
// Bugs are not UserErrors — those show a generic message.
// ─────────────────────────────────────────────────────────────
export class UserError extends Error {}
