import { useCallback, useEffect, useRef, useState } from "react";
import {
  interviewEventUrl,
  type InterviewEventType,
  type InterviewEventView,
} from "../api/interview";

const eventTypes: InterviewEventType[] = [
  "interview.started",
  "question.generated",
  "answer.received",
  "evaluation.completed",
  "followup.generated",
  "interview.completed",
  "interview.failed",
  "interview.cancelled",
  "agent.progress",
];

export type InterviewEventConnection =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "closed";

interface UseInterviewEventsOptions {
  interviewId: string | undefined;
  userId: string | undefined;
  enabled?: boolean;
  onEvent?(event: InterviewEventView): void;
}

export function useInterviewEvents({
  interviewId,
  userId,
  enabled = true,
  onEvent,
}: UseInterviewEventsOptions) {
  const [events, setEvents] = useState<InterviewEventView[]>([]);
  const [connection, setConnection] = useState<InterviewEventConnection>("idle");
  const [generation, setGeneration] = useState(0);
  const seenIds = useRef(new Set<number>());
  const lastEventId = useRef(0);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    setEvents([]);
    seenIds.current.clear();
    lastEventId.current = 0;
  }, [interviewId, userId]);

  useEffect(() => {
    if (!enabled || !interviewId || !userId) {
      setConnection("idle");
      return;
    }

    setConnection(lastEventId.current > 0 ? "reconnecting" : "connecting");
    const source = new EventSource(
      interviewEventUrl(interviewId, userId, lastEventId.current),
    );
    let terminal = false;

    const receive = (message: Event): void => {
      if (!(message instanceof MessageEvent)) return;
      try {
        const event = JSON.parse(message.data) as InterviewEventView;
        if (seenIds.current.has(event.id)) return;
        seenIds.current.add(event.id);
        lastEventId.current = Math.max(lastEventId.current, event.id);
        setEvents((current) => [...current, event].slice(-40));
        onEventRef.current?.(event);
        if (
          event.type === "interview.completed" ||
          event.type === "interview.failed" ||
          event.type === "interview.cancelled"
        ) {
          terminal = true;
          setConnection("closed");
          source.close();
        }
      } catch {
        // Ignore malformed transport data; business state is refreshed via REST.
      }
    };

    source.onopen = () => setConnection("connected");
    source.onerror = () => {
      if (!terminal) setConnection("reconnecting");
    };
    for (const type of eventTypes) source.addEventListener(type, receive);

    return () => {
      for (const type of eventTypes) source.removeEventListener(type, receive);
      source.close();
    };
  }, [enabled, generation, interviewId, userId]);

  const reconnect = useCallback(() => {
    setGeneration((value) => value + 1);
  }, []);

  return { events, connection, reconnect };
}
