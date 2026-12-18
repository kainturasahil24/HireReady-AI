/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React from "react";
import TestRenderer from "react-test-renderer";

import { useVoiceInterview, voiceErrorMessage } from "../src/hooks/use-voice-interview";

type AnyRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  startCalls: number;
  stopCalls: number;
  abortCalls: number;
  startShouldThrow: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  emitResult(results: any, resultIndex?: number): void;
  emitError(error: string): void;
  emitEnd(): void;
};

let instances: AnyRecognition[] = [];
let speechCancelCalls = 0;

class FakeRecognition implements AnyRecognition {
  continuous = false;
  interimResults = false;
  lang = "";
  onresult: ((event: any) => void) | null = null;
  onerror: ((event: any) => void) | null = null;
  onend: (() => void) | null = null;
  startCalls = 0;
  stopCalls = 0;
  abortCalls = 0;
  startShouldThrow = false;

  constructor() {
    instances.push(this);
  }

  start() {
    this.startCalls += 1;
    if (this.startShouldThrow) throw new Error("start failed");
  }

  stop() {
    this.stopCalls += 1;
  }

  abort() {
    this.abortCalls += 1;
  }

  emitResult(results: any, resultIndex = 0) {
    this.onresult?.({ resultIndex, results });
  }

  emitError(error: string) {
    this.onerror?.({ error });
  }

  emitEnd() {
    this.onend?.();
  }
}

class FakeUtterance {
  text: string;
  constructor(text: string) {
    this.text = text;
  }
}

const originalWindow = (globalThis as any).window;
const originalUtterance = (globalThis as any).SpeechSynthesisUtterance;

function installSpeech({ supported = true, synthesis = true } = {}) {
  const win: any = {
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms),
    clearTimeout: (id: any) => clearTimeout(id),
  };
  if (supported) win.SpeechRecognition = FakeRecognition;
  if (synthesis) {
    win.speechSynthesis = {
      cancel: () => {
        speechCancelCalls += 1;
      },
      speak: (utterance: FakeUtterance) => {
        assert.ok(utterance instanceof FakeUtterance);
      },
    };
    (globalThis as any).SpeechSynthesisUtterance = FakeUtterance;
  }
  (globalThis as any).window = win;
}

const latestRef: { current: ReturnType<typeof useVoiceInterview> | null } = {
  current: null,
};

function HookHost({ onTranscript }: { onTranscript: (text: string) => void }) {
  const hook = useVoiceInterview(onTranscript);
  React.useEffect(() => {
    latestRef.current = hook;
  });
  return null;
}

async function flushTimers() {
  await TestRenderer.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

async function renderHook(onTranscript: (text: string) => void) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(React.createElement(HookHost, { onTranscript }));
  });
  await flushTimers();
  return {
    get current() {
      assert.ok(latestRef.current);
      return latestRef.current;
    },
    async rerender(next: (text: string) => void) {
      await TestRenderer.act(async () => {
        renderer.update(React.createElement(HookHost, { onTranscript: next }));
      });
    },
    async unmount() {
      await TestRenderer.act(async () => {
        renderer.unmount();
      });
    },
  };
}

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  instances = [];
  speechCancelCalls = 0;
  latestRef.current = null;
});

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as any).window;
  } else {
    (globalThis as any).window = originalWindow;
  }
  if (originalUtterance === undefined) {
    delete (globalThis as any).SpeechSynthesisUtterance;
  } else {
    (globalThis as any).SpeechSynthesisUtterance = originalUtterance;
  }
});

test("voice: unsupported browser reports supported=false and start is a safe no-op", async () => {
  installSpeech({ supported: false });
  const hook = await renderHook(() => {});
  assert.equal(hook.current.supported, false);
  await TestRenderer.act(async () => {
    hook.current.start();
  });
  assert.equal(hook.current.listening, false);
  assert.equal(instances.length, 0);
});

test("voice: start and stop control recognition and listening state", async () => {
  installSpeech();
  const hook = await renderHook(() => {});
  assert.equal(hook.current.supported, true);
  assert.equal(instances.length, 1);
  const rec = instances[0];

  await TestRenderer.act(async () => {
    hook.current.start();
  });
  assert.equal(rec.startCalls, 1);
  assert.equal(hook.current.listening, true);

  await TestRenderer.act(async () => {
    hook.current.stop();
  });
  assert.equal(rec.stopCalls, 1);
  assert.equal(hook.current.listening, false);

  await TestRenderer.act(async () => {
    rec.emitEnd();
  });
  assert.equal(hook.current.listening, false);
});

test("voice: permission denied shows a clear error and stops listening", async () => {
  installSpeech();
  const hook = await renderHook(() => {});
  await TestRenderer.act(async () => {
    hook.current.start();
  });
  await TestRenderer.act(async () => {
    instances[0].emitError("not-allowed");
  });
  assert.equal(hook.current.listening, false);
  assert.match(hook.current.error ?? "", /permission was denied/i);
});

test("voice: microphone unavailable shows a clear error", async () => {
  installSpeech();
  const hook = await renderHook(() => {});
  await TestRenderer.act(async () => {
    hook.current.start();
  });
  await TestRenderer.act(async () => {
    instances[0].emitError("audio-capture");
  });
  assert.equal(hook.current.listening, false);
  assert.match(hook.current.error ?? "", /No microphone was found/i);
});

test("voice: recognition errors map to messages and aborted does not show an error", async () => {
  assert.match(voiceErrorMessage("network"), /network connection/i);
  assert.match(voiceErrorMessage("unknown-code"), /Microphone error/i);

  installSpeech();
  const hook = await renderHook(() => {});
  await TestRenderer.act(async () => {
    hook.current.start();
  });
  await TestRenderer.act(async () => {
    instances[0].emitError("network");
  });
  assert.match(hook.current.error ?? "", /network connection/i);
  assert.equal(hook.current.listening, false);

  // Starting clears the previous error, and an aborted error stays silent.
  await TestRenderer.act(async () => {
    hook.current.start();
  });
  assert.equal(hook.current.error, null);
  await TestRenderer.act(async () => {
    instances[0].emitError("aborted");
  });
  assert.equal(hook.current.error, null);
});

test("voice: start failure is caught with a clear error", async () => {
  installSpeech();
  const hook = await renderHook(() => {});
  instances[0].startShouldThrow = true;
  await TestRenderer.act(async () => {
    hook.current.start();
  });
  assert.equal(hook.current.listening, false);
  assert.match(hook.current.error ?? "", /Could not start the microphone/i);
});

test("voice: repeated start does not create duplicate recognition sessions", async () => {
  installSpeech();
  const hook = await renderHook(() => {});
  const rec = instances[0];
  await TestRenderer.act(async () => {
    hook.current.start();
    hook.current.start();
  });
  assert.equal(rec.startCalls, 1);
  assert.equal(hook.current.listening, true);

  await TestRenderer.act(async () => {
    hook.current.stop();
  });
  await TestRenderer.act(async () => {
    hook.current.start();
  });
  assert.equal(rec.startCalls, 2);
});

test("voice: unmount aborts recognition and cancels speech synthesis", async () => {
  installSpeech();
  const hook = await renderHook(() => {});
  await TestRenderer.act(async () => {
    hook.current.start();
  });
  const rec = instances[0];
  const savedResultHandler = rec.onresult;
  await hook.unmount();
  assert.equal(rec.abortCalls, 1);
  assert.equal(rec.onresult, null);
  assert.equal(rec.onerror, null);
  assert.equal(rec.onend, null);
  assert.equal(speechCancelCalls, 1);

  // A late event from the old handler must not throw or update state.
  assert.doesNotThrow(() => {
    savedResultHandler?.({
      resultIndex: 0,
      results: [{ 0: { transcript: "late" }, isFinal: true }],
    });
  });
});

test("voice: callback changes do not recreate recognition and use the latest callback", async () => {
  installSpeech();
  const first: string[] = [];
  const second: string[] = [];
  const hook = await renderHook((text) => first.push(text));
  const rec = instances[0];
  assert.equal(instances.length, 1);

  await hook.rerender((text) => second.push(text));
  // No recognition reinitialization on callback change.
  assert.equal(instances.length, 1);
  assert.equal(rec.abortCalls, 0);

  await TestRenderer.act(async () => {
    hook.current.start();
  });
  await TestRenderer.act(async () => {
    rec.emitResult([{ 0: { transcript: "hello " }, isFinal: true }]);
  });
  assert.deepEqual(first, []);
  assert.deepEqual(second, ["hello"]);
});
