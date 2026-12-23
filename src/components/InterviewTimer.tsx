import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Timer } from "lucide-react";

import {
  heartbeatInterviewTimer,
  pauseInterviewTimer,
  startInterviewTimer,
} from "@/lib/aht.functions";

export function formatDuration(totalSeconds: number) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Live clock that starts automatically when the interview is opened. Hidden tabs keep running (for example, during Zoom); leaving the page pauses, finishing stops for good, and an abandoned segment stops at its last heartbeat after 10 minutes. */
export function InterviewTimer(props: {
  kind: "recruitment" | "manager" | "admon";
  evaluationId: string | null | undefined;
  startedAt: string | null | undefined;
  endedAt: string | null | undefined;
  handleSeconds: number | null | undefined;
  canStart: boolean;
}) {
  const start = useServerFn(startInterviewTimer);
  const pause = useServerFn(pauseInterviewTimer);
  const beat = useServerFn(heartbeatInterviewTimer);
  const finished = props.endedAt != null;
  // A finished interview keeps its last segment start saved; it is not a running segment,
  // and holding it here would stop the clock from restarting when the interview is reopened.
  const savedStart = finished ? null : (props.startedAt ?? null);
  const [startedAt, setStartedAt] = useState<string | null>(savedStart);
  const [accumulated, setAccumulated] = useState<number>(props.handleSeconds ?? 0);
  const [now, setNow] = useState(() => Date.now());
  const autoStarted = useRef(false);
  useEffect(() => {
    setStartedAt(savedStart);
    setAccumulated(props.handleSeconds ?? 0);
  }, [savedStart, props.handleSeconds]);

  const running = Boolean(startedAt) && !finished;

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    const id = props.evaluationId;
    // Only editors heartbeat; read-only viewers must not claim the interview's time.
    const hb =
      id && props.canStart
        ? setInterval(() => {
            beat({ data: { kind: props.kind, evaluationId: id } })
              .then((r) => {
                if (!r.ok || !("startedAt" in r) || !startedRef.current) return;
                startedRef.current = r.startedAt;
                setStartedAt(r.startedAt);
                setAccumulated(r.handleSeconds);
                setNow(Date.now());
              })
              .catch(() => {});
          }, 60_000)
        : null;
    return () => {
      clearInterval(t);
      if (hb) clearInterval(hb);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, props.evaluationId, props.kind, props.canStart]);

  // Serialize start/pause requests so they never race on the server.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const startedRef = useRef<string | null>(startedAt);
  startedRef.current = startedAt;

  // Auto-start once. Switching tabs or minimizing must not pause a live interview.
  useEffect(() => {
    if (finished || !props.canStart || !props.evaluationId) return;
    const id = props.evaluationId;
    const kind = props.kind;
    const doStart = () => {
      if (startedRef.current || autoStarted.current) return;
      autoStarted.current = true;
      queue.current = queue.current
        .then(() => start({ data: { kind, evaluationId: id } }))
        .then((r) => {
          if (!autoStarted.current) return; // paused again meanwhile
          startedRef.current = r.startedAt;
          setStartedAt(r.startedAt);
          setNow(Date.now());
        })
        .catch(() => {
          autoStarted.current = false;
        });
    };
    const doPause = () => {
      const s = startedRef.current;
      if (!autoStarted.current && !s) return;
      autoStarted.current = false;
      if (s) {
        const elapsed = Math.max(0, Math.round((Date.now() - new Date(s).getTime()) / 1000));
        setAccumulated((a) => a + elapsed);
      }
      startedRef.current = null;
      setStartedAt(null);
      queue.current = queue.current
        .then(() => pause({ data: { kind, evaluationId: id } }))
        .catch(() => {});
    };
    const onPageShow = () => doStart();
    doStart();
    window.addEventListener("pagehide", doPause);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", doPause);
      window.removeEventListener("pageshow", onPageShow);
      doPause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.evaluationId, props.kind, props.canStart, finished]);

  if (finished) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-3 py-1 text-xs font-semibold">
        <Timer className="h-3.5 w-3.5" /> Duration {formatDuration(props.handleSeconds ?? 0)}
      </span>
    );
  }
  const elapsed = startedAt
    ? Math.max(0, Math.round((now - new Date(startedAt).getTime()) / 1000))
    : 0;
  const total = accumulated + elapsed;
  if (startedAt || total > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 font-mono text-sm font-semibold text-primary">
        <Timer className="h-4 w-4" /> {formatDuration(total)}
      </span>
    );
  }
  return null;
}
