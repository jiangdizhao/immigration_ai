import type { CommercialPreparationCustomerView } from "./contracts";

export type CustomerCollaborationState =
  | "no_available_assignment"
  | "assignment_unavailable"
  | "consent_required"
  | "active"
  | "response_required"
  | "withdrawn"
  | "not_granted";

/** These labels follow only the customer-scoped response, not inferred assignment history. */
export function customerCollaborationState(
  view: CommercialPreparationCustomerView
): CustomerCollaborationState {
  if (!view.assignment) {
    return "no_available_assignment";
  }
  if (view.assignment.status !== "active") {
    return "assignment_unavailable";
  }
  if (view.consent === "withdrawn") {
    return "withdrawn";
  }
  if (
    view.consent === "active" &&
    view.requests.some((request) => request.canRespond)
  ) {
    return "response_required";
  }
  if (view.consent === "active") {
    return "active";
  }
  if (view.canGrantConsent) {
    return "consent_required";
  }
  return "not_granted";
}
