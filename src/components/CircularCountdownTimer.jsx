import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";

const CIRCUMFERENCE = 100;

const CircularCountdownTimer = forwardRef(function CircularCountdownTimer(
  { initialSeconds = 15, onExpire },
  ref
) {
  const [remaining, setRemaining] = useState(initialSeconds);
  const [progress, setProgress] = useState(initialSeconds > 0 ? 1 : 0);
  const [running, setRunning] = useState(false);
  const frameRef = useRef(null);
  const expiryRef = useRef(null);
  const endTimeRef = useRef(null);
  const durationMsRef = useRef(0);
  const pausedRemainingMsRef = useRef(0);
  const runningRef = useRef(false);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  const expireWhenDue = useCallback(function expireTimer() {
    if (!runningRef.current || endTimeRef.current === null) return;
    const remainingMs = endTimeRef.current - performance.now();
    if (remainingMs > 0) {
      expiryRef.current = setTimeout(expireTimer, remainingMs);
      return;
    }

    if (expiryRef.current !== null) {
      clearTimeout(expiryRef.current);
      expiryRef.current = null;
    }
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    endTimeRef.current = null;
    pausedRemainingMsRef.current = 0;
    runningRef.current = false;
    setRemaining(0);
    setProgress(0);
    setRunning(false);
    onExpireRef.current?.();
  }, []);

  const stop = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (expiryRef.current !== null) {
      clearTimeout(expiryRef.current);
      expiryRef.current = null;
    }
    endTimeRef.current = null;
    pausedRemainingMsRef.current = 0;
    runningRef.current = false;
    setRunning(false);
  }, []);

  const pause = useCallback(() => {
    if (endTimeRef.current !== null) {
      pausedRemainingMsRef.current = Math.max(0, endTimeRef.current - performance.now());
    }
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (expiryRef.current !== null) {
      clearTimeout(expiryRef.current);
      expiryRef.current = null;
    }
    endTimeRef.current = null;
    runningRef.current = false;
    setRunning(false);
  }, []);

  const resume = useCallback(() => {
    const remainingMs = pausedRemainingMsRef.current;
    if (!(remainingMs > 0) || endTimeRef.current !== null) return;
    durationMsRef.current = Math.max(durationMsRef.current, remainingMs);
    endTimeRef.current = performance.now() + remainingMs;
    runningRef.current = true;
    setRunning(true);
    setRemaining(Math.ceil(remainingMs / 1000));
    setProgress(remainingMs / durationMsRef.current);
    expiryRef.current = setTimeout(expireWhenDue, remainingMs);

    const tick = () => {
      if (endTimeRef.current === null) return;
      const nextMs = Math.max(0, endTimeRef.current - performance.now());
      setRemaining(Math.ceil(nextMs / 1000));
      setProgress(nextMs / durationMsRef.current);
      if (nextMs === 0) { expireWhenDue(); return; }
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
  }, [expireWhenDue]);

  const start = useCallback((seconds) => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (expiryRef.current !== null) {
      clearTimeout(expiryRef.current);
      expiryRef.current = null;
    }
    pausedRemainingMsRef.current = 0;

    const parsedSeconds = Number(seconds);
    const duration = Number.isFinite(parsedSeconds) ? Math.max(0, Math.floor(parsedSeconds)) : 0;
    setRemaining(duration);
    setProgress(duration > 0 ? 1 : 0);
    durationMsRef.current = duration * 1000;

    if (duration === 0) {
      endTimeRef.current = null;
      runningRef.current = false;
      setRunning(false);
      onExpireRef.current?.();
      return;
    }

    endTimeRef.current = performance.now() + durationMsRef.current;
    runningRef.current = true;
    setRunning(true);
    expiryRef.current = setTimeout(expireWhenDue, durationMsRef.current);

    const tick = () => {
      if (endTimeRef.current === null) return;
      const remainingMs = Math.max(0, endTimeRef.current - performance.now());
      const nextRemaining = Math.ceil(remainingMs / 1000);
      setRemaining(nextRemaining);
      setProgress(remainingMs / durationMsRef.current);

      if (remainingMs === 0) {
        expireWhenDue();
        return;
      }

      frameRef.current = requestAnimationFrame(tick);
    };

    frameRef.current = requestAnimationFrame(tick);
  }, [expireWhenDue]);

  const addSeconds = useCallback((seconds) => {
    const parsedSeconds = Number(seconds);
    const secondsToAdd = Number.isFinite(parsedSeconds) ? Math.floor(parsedSeconds) : 0;
    const now = performance.now();
    if (
      secondsToAdd <= 0 ||
      !runningRef.current ||
      endTimeRef.current === null ||
      endTimeRef.current <= now
    ) return;

    const addedMs = secondsToAdd * 1000;
    const remainingMs = endTimeRef.current + addedMs - now;
    endTimeRef.current += addedMs;
    durationMsRef.current += addedMs;
    setRemaining(Math.ceil(remainingMs / 1000));
    setProgress(remainingMs / durationMsRef.current);
    if (expiryRef.current !== null) clearTimeout(expiryRef.current);
    expiryRef.current = setTimeout(expireWhenDue, remainingMs);
  }, [expireWhenDue]);

  useImperativeHandle(ref, () => ({
    start,
    resetBidTimer: start,
    addSeconds,
    stop,
    pause,
    resume,
  }), [addSeconds, start, stop, pause, resume]);

  useEffect(() => () => stop(), [stop]);

  const timerState = remaining <= 3 ? "danger" : remaining <= 5 ? "warning" : "normal";

  return (
    <div
      className={`auction-countdown auction-countdown-${timerState}`}
      role="timer"
      aria-label={`${remaining} seconds left`}
      aria-live="off"
      data-running={running}
    >
      <svg className="auction-countdown-ring" viewBox="0 0 100 100" aria-hidden="true">
        <circle className="auction-countdown-track" cx="50" cy="50" r="44" />
        <circle
          className="auction-countdown-progress"
          cx="50"
          cy="50"
          r="44"
          pathLength={CIRCUMFERENCE}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div className="auction-countdown-readout">
        <strong>{String(remaining).padStart(2, "0")}</strong>
        <span>SEC LEFT</span>
      </div>
    </div>
  );
});

export default CircularCountdownTimer;
