/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import * as React from "react";

/** Map SpeechRecognition error codes to clear, actionable messages. */
export function voiceErrorMessage(code: string | undefined): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission was denied. Allow microphone access in your browser, then try again.";
    case "audio-capture":
      return "No microphone was found. Connect a microphone and try again.";
    case "no-speech":
      return "No speech was detected. Try again and speak clearly.";
    case "network":
      return "Speech recognition needs a network connection. Check your connection and try again.";
    case "language-not-supported":
      return "Speech recognition does not support English (US) in this browser.";
    case "aborted":
      return "Speech recognition was stopped.";
    default:
      return "Microphone error. Check your microphone and browser permissions, then try again.";
  }
}

export function useVoiceInterview(onTranscript: (text: string) => void) {
  const [supported, setSupported] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const recognitionRef = React.useRef<any>(null);
  const finalRef = React.useRef("");
  const mutedRef = React.useRef(muted);
  const onTranscriptRef = React.useRef(onTranscript);
  const activeRef = React.useRef(false);
  const mountedRef = React.useRef(true);

  // Keep the latest callback without recreating the recognition instance.
  React.useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  React.useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  React.useEffect(() => {
    mountedRef.current = true;
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SR) {
      const timer = window.setTimeout(() => {
        if (mountedRef.current) setSupported(false);
      }, 0);
      return () => {
        mountedRef.current = false;
        window.clearTimeout(timer);
      };
    }
    const timer = window.setTimeout(() => {
      if (mountedRef.current) setSupported(true);
    }, 0);
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (event: any) => {
      if (!mountedRef.current) return;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalRef.current += `${transcript} `;
        } else {
          interim += transcript;
        }
      }
      onTranscriptRef.current((finalRef.current + interim).trim());
    };
    rec.onerror = (event: any) => {
      activeRef.current = false;
      if (!mountedRef.current) return;
      setListening(false);
      const code = event?.error ?? "";
      if (code === "aborted") return;
      setError(voiceErrorMessage(code));
    };
    rec.onend = () => {
      activeRef.current = false;
      if (mountedRef.current) setListening(false);
    };
    recognitionRef.current = rec;
    return () => {
      mountedRef.current = false;
      window.clearTimeout(timer);
      activeRef.current = false;
      // Remove handlers so late browser events cannot update state after unmount.
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      if ("speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const start = React.useCallback(() => {
    if (!recognitionRef.current) return;
    // Prevent a second recognition session while one is already active.
    if (activeRef.current) return;
    activeRef.current = true;
    setError(null);
    finalRef.current = "";
    try {
      recognitionRef.current.start();
      if (mountedRef.current) setListening(true);
    } catch {
      activeRef.current = false;
      if (!mountedRef.current) return;
      setError("Could not start the microphone. Check your browser settings and try again.");
      setListening(false);
    }
  }, []);

  const stop = React.useCallback(() => {
    activeRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    if (mountedRef.current) setListening(false);
  }, []);

  const speak = React.useCallback((text: string) => {
    if (mutedRef.current) return;
    if (!("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      window.speechSynthesis.speak(utterance);
    } catch {
      // ignore
    }
  }, []);

  const cancelSpeech = React.useCallback(() => {
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  return {
    supported,
    listening,
    muted,
    setMuted,
    error,
    start,
    stop,
    speak,
    cancelSpeech,
  };
}
