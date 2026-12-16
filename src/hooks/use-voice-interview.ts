/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import * as React from "react";

export function useVoiceInterview(onTranscript: (text: string) => void) {
  const [supported, setSupported] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const recognitionRef = React.useRef<any>(null);
  const finalRef = React.useRef("");
  const mutedRef = React.useRef(muted);

  React.useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  React.useEffect(() => {
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SR) {
      const timer = window.setTimeout(() => setSupported(false), 0);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => setSupported(true), 0);
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (event: any) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalRef.current += `${transcript} `;
        } else {
          interim += transcript;
        }
      }
      onTranscript((finalRef.current + interim).trim());
    };
    rec.onerror = (event: any) => {
      setError(event?.error ?? "Microphone error.");
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
    };
    recognitionRef.current = rec;
    return () => {
      window.clearTimeout(timer);
      try {
        rec.abort();
      } catch {
        // ignore
      }
    };
  }, [onTranscript]);

  const start = React.useCallback(() => {
    if (!recognitionRef.current) return;
    setError(null);
    finalRef.current = "";
    try {
      recognitionRef.current.start();
      setListening(true);
    } catch {
      setError("Could not start the microphone.");
      setListening(false);
    }
  }, []);

  const stop = React.useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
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
