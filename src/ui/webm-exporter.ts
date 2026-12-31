/**
 * @module src/ui/webm-exporter
 * Animated WebM timeline video exporter (`LOT-19`) using `MediaRecorder`
 * over `HTMLCanvasElement.captureStream(fps)` with frame-synchronized year stepping.
 */

export interface WebmTimelineRecorderOptions {
  readonly canvas: HTMLCanvasElement;
  readonly startYear: number;
  readonly endYear: number;
  readonly fps?: number;
  readonly yearsPerSecond?: number;
  readonly onStepYear: (year: number) => void;
  readonly onFinished?: (blob: Blob) => void;
}

export interface WebmTimelineRecorderHandle {
  stop(): Promise<Blob>;
}

const PREFERRED_WEBM_MIME_TYPES = [
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
] as const;

/**
 * Selects the best supported WebM MIME type for `MediaRecorder`, or `null`
 * if `MediaRecorder` / WebM recording is unavailable.
 */
export function selectSupportedWebmMimeType(
  mediaRecorderClass:
    | { isTypeSupported(mimeType: string): boolean }
    | undefined = typeof MediaRecorder !== "undefined"
    ? MediaRecorder
    : undefined,
): string | null {
  if (
    !mediaRecorderClass ||
    typeof mediaRecorderClass.isTypeSupported !== "function"
  ) {
    return null;
  }
  for (const mime of PREFERRED_WEBM_MIME_TYPES) {
    if (mediaRecorderClass.isTypeSupported(mime)) {
      return mime;
    }
  }
  return null;
}

/**
 * Starts recording the WebGL canvas while stepping `year` from `startYear`
 * to `endYear` in `requestAnimationFrame` cadence, resolving a WebM `Blob`.
 */
export async function createWebmTimelineRecorder(
  options: WebmTimelineRecorderOptions,
): Promise<WebmTimelineRecorderHandle> {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof options.canvas.captureStream !== "function"
  ) {
    throw new Error(
      "MediaRecorder or canvas.captureStream is not supported in this browser.",
    );
  }

  const fps = Math.max(1, Math.min(60, options.fps ?? 24));
  const yearsPerSecond = Math.max(0.25, options.yearsPerSecond ?? 2);
  const mimeType = selectSupportedWebmMimeType(MediaRecorder);
  const stream = options.canvas.captureStream(fps);
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType })
    : new MediaRecorder(stream);

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  let rafId = 0;
  let stopped = false;
  let currentYear = options.startYear;
  let lastTs = performance.now();

  const stopPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType ?? "video/webm" });
      options.onFinished?.(blob);
      resolve(blob);
    };
  });

  const step = (now: number) => {
    if (stopped) return;
    const dtSec = Math.min(0.2, Math.max(0, (now - lastTs) / 1000));
    lastTs = now;
    currentYear = Math.min(
      options.endYear,
      currentYear + dtSec * yearsPerSecond,
    );
    options.onStepYear(currentYear);
    if (currentYear >= options.endYear) {
      stopped = true;
      recorder.stop();
      return;
    }
    rafId = requestAnimationFrame(step);
  };

  options.onStepYear(options.startYear);
  recorder.start(100);
  rafId = requestAnimationFrame(step);

  return {
    stop: () => {
      if (!stopped) {
        stopped = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (recorder.state !== "inactive") recorder.stop();
      }
      return stopPromise;
    },
  };
}
