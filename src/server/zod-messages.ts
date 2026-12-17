import { z } from "zod";

/**
 * Sentences a member can act on for every rule that has no message of its own. Without this,
 * Zod's technical default ("Too small: expected string to have >=20 characters") reaches the screen.
 * Messages written in a schema always win over these.
 */
export function readableMessage(issue: { code?: string; origin?: string; minimum?: unknown; maximum?: unknown; input?: unknown }): string {
  const list = issue.origin === "array" || issue.origin === "set";
  switch (issue.code) {
    case "too_small":
      if (issue.origin === "string") return issue.input === "" || issue.minimum === 1 ? "Please fill this in." : `Use at least ${issue.minimum} characters.`;
      if (list) return issue.minimum === 1 ? "Choose at least one." : `Choose at least ${issue.minimum}.`;
      return `Must be at least ${issue.minimum}.`;
    case "too_big":
      if (issue.origin === "string") return `Use at most ${issue.maximum} characters.`;
      if (list) return `Choose at most ${issue.maximum}.`;
      return `Must be at most ${issue.maximum}.`;
    case "invalid_type":
      return issue.input === undefined || issue.input === null ? "Please fill this in." : "This value isn't valid.";
    case "unrecognized_keys":
      return "This request contains a field we don't know.";
    default:
      return "This value isn't valid.";
  }
}

z.config({ customError: (issue) => readableMessage(issue as Parameters<typeof readableMessage>[0]) });
