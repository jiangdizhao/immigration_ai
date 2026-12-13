import type { GuidanceDestination } from "./project-guidance";

const highlight = ["outline-2", "outline-offset-4", "outline-blue-700"];

/** Scroll the Workbench pane without moving the surrounding page. */
export function bringWorkspaceControlIntoView(element: HTMLElement) {
  for (
    let parent = element.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    if (
      !/^(auto|scroll)$/u.test(getComputedStyle(parent).overflowY) ||
      parent.scrollHeight <= parent.clientHeight
    ) {
      continue;
    }
    const pane = parent.getBoundingClientRect();
    const target = element.getBoundingClientRect();
    if (target.top < pane.top || target.bottom > pane.bottom) {
      parent.scrollTop += target.top - pane.top - 16;
    }
    return;
  }
}

/** Focus the rendered control only within the requested result and workspace. */
export function locateGuidanceControl(
  region: HTMLElement,
  destination: GuidanceDestination
): (() => void) | null {
  const controls = Array.from(
    region.querySelectorAll<HTMLElement>(
      "[data-testid], [data-guidance-control]"
    )
  );
  const element = controls.find(
    (entry) =>
      (entry.dataset.testid === destination.control ||
        entry.dataset.guidanceControl === destination.control) &&
      (!destination.resultId ||
        entry.closest<HTMLElement>("[data-guidance-result]")?.dataset
          .guidanceResult === destination.resultId)
  );
  if (!element) {
    if (destination.revealControl) {
      const opener = controls.find(
        (entry) => entry.dataset.testid === destination.revealControl
      );
      if (opener instanceof HTMLButtonElement && !opener.disabled) {
        opener.click();
      }
    }
    return null;
  }
  if (element.matches(":disabled")) return null;
  for (
    let parent: HTMLElement | null = element;
    parent && parent !== region;
    parent = parent.parentElement
  ) {
    if (parent instanceof HTMLDetailsElement) {
      parent.open = true;
    }
  }
  if (
    destination.openForm &&
    destination.view === "student500" &&
    destination.control === "student500-edit-open"
  ) {
    if (!(element instanceof HTMLButtonElement) || element.disabled) {
      return null;
    }
    element.click();
  }
  element.classList.add(...highlight);
  bringWorkspaceControlIntoView(element);
  const focusTarget =
    element instanceof HTMLLabelElement
      ? (element.control ?? element)
      : element instanceof HTMLDetailsElement
        ? (element.querySelector<HTMLElement>(":scope > summary") ?? element)
        : element;
  if (
    !focusTarget.matches(
      "button, input, select, textarea, a, summary, [tabindex]"
    )
  ) {
    focusTarget.tabIndex = -1;
  }
  focusTarget.focus({ preventScroll: true });
  return () => element.classList.remove(...highlight);
}
