"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildProjectJourney,
  type ProjectJourney,
  type ProjectJourneyLoadAction,
  type ProjectJourneyLoadState,
  parseProjectStateResponse,
  projectJourneyFailureForStatus,
  projectJourneyLoadReducer,
  projectJourneyStateRequest,
} from "./project-journey";

export type ProjectJourneyClientLoad =
  | { projectId: null; status: "idle" }
  | { projectId: string; requestId: number; status: "loading" }
  | Extract<ProjectJourneyLoadState, { status: "ready" | "failed" }>;

export async function readProjectJourney(
  projectId: string,
  signal: AbortSignal,
  send: typeof fetch = fetch
) {
  const request = projectJourneyStateRequest(projectId, signal);
  const response = await send(request.url, request.init);
  if (!response.ok) {
    return {
      ok: false,
      reason: projectJourneyFailureForStatus(response.status),
    } as const;
  }
  const state = parseProjectStateResponse(await response.json(), projectId);
  return state
    ? ({ ok: true, state, journey: buildProjectJourney(state) } as const)
    : ({ ok: false, reason: "invalid_response" } as const);
}

type ProjectJourneyRead = {
  journey: ProjectJourney;
  isCurrent: () => boolean;
};

export function useProjectJourney(projectId: string | null): {
  load: ProjectJourneyClientLoad;
  refresh: () => void;
  readForTurn: () => Promise<ProjectJourneyRead | null>;
} {
  const [loadState, setLoadState] = useState<ProjectJourneyLoadState | null>(
    null
  );
  const inFlight = useRef<{
    projectId: string;
    controller: AbortController;
    result: Promise<ProjectJourneyRead | null>;
  } | null>(null);
  const requestId = useRef(0);

  const dispatch = useCallback((action: ProjectJourneyLoadAction) => {
    setLoadState((current) => projectJourneyLoadReducer(current, action));
  }, []);

  const startRead = useCallback(
    (activeProjectId: string, updateProjection = true) => {
      inFlight.current?.controller.abort();
      const currentRequestId = ++requestId.current;
      const controller = new AbortController();
      if (updateProjection) {
        dispatch({
          type: "started",
          projectId: activeProjectId,
          requestId: currentRequestId,
        });
      }

      async function load() {
        try {
          const result = await readProjectJourney(
            activeProjectId,
            controller.signal
          );
          if (controller.signal.aborted) {
            return null;
          }
          if (!result.ok) {
            if (updateProjection) {
              dispatch({
                type: "failed",
                projectId: activeProjectId,
                requestId: currentRequestId,
                reason: result.reason,
              });
            }
            return null;
          }
          const { state, journey } = result;
          if (updateProjection) {
            dispatch({
              type: "loaded",
              projectId: activeProjectId,
              requestId: currentRequestId,
              state,
              journey,
            });
          }
          return {
            journey,
            isCurrent: () =>
              !controller.signal.aborted &&
              requestId.current === currentRequestId,
          };
        } catch {
          if (updateProjection && !controller.signal.aborted) {
            dispatch({
              type: "failed",
              projectId: activeProjectId,
              requestId: currentRequestId,
              reason: "network_error",
            });
          }
          return null;
        }
      }

      const result = load().finally(() => {
        if (inFlight.current?.controller === controller) {
          inFlight.current = null;
        }
      });
      inFlight.current = { projectId: activeProjectId, controller, result };
      return result;
    },
    [dispatch]
  );

  const refresh = useCallback(() => {
    if (projectId) {
      startRead(projectId);
    }
  }, [projectId, startRead]);

  const readForTurn = useCallback(() => {
    if (!projectId) {
      return Promise.resolve(null);
    }
    // Reuse an authorized refresh in flight. A turn-only read keeps the visible
    // projection mounted, including any open business form.
    const pending = inFlight.current;
    return pending?.projectId === projectId
      ? pending.result
      : startRead(projectId, false);
  }, [projectId, startRead]);

  useEffect(() => {
    if (!projectId) {
      setLoadState(null);
      return;
    }
    startRead(projectId);
    return () => {
      if (inFlight.current?.projectId === projectId) {
        inFlight.current.controller.abort();
        inFlight.current = null;
      }
    };
  }, [projectId, startRead]);

  if (!projectId) {
    return { load: { projectId: null, status: "idle" }, refresh, readForTurn };
  }

  const visibleState = loadState?.projectId === projectId ? loadState : null;
  return {
    load: visibleState ?? {
      projectId,
      requestId: requestId.current,
      status: "loading",
    },
    refresh,
    readForTurn,
  };
}
