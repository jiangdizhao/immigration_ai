/** Keep a draft and pending request attached to the assignment being reviewed. */
export function staffAssignmentMayChange(input: {
  loading: boolean;
  busy: boolean;
  preparationBusy: boolean;
  draftOpen: boolean;
}): boolean {
  return (
    !input.loading && !input.busy && !input.preparationBusy && !input.draftOpen
  );
}

export function isCurrentStaffAssignment(
  requested: string,
  current: string | null
): boolean {
  return requested === current;
}

export function assignmentScopedValue<T>(
  owner: string | null,
  selected: string | null,
  value: T | null
): T | null {
  return owner !== null && owner === selected ? value : null;
}
