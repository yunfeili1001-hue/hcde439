import test from "node:test";
import assert from "node:assert/strict";
import { parseFrame, getDisplayState } from "./protocol.mjs";

function frame(overrides = {}) {
  return {
    type: "wildguard",
    v: 1,
    distance_cm: 18.5,
    light: 700,
    day: true,
    near: false,
    led: false,
    uptime_ms: 1234,
    ...overrides,
  };
}

test("normalizes a JSON frame with CRLF, whitespace and BOM", () => {
  const data = frame();
  assert.deepEqual(parseFrame(`\uFEFF  ${JSON.stringify(data)}\r\n`), {
    ok: true,
    frame: data,
  });
});

test("does not copy unrelated incoming properties into application state", () => {
  const data = frame();
  assert.deepEqual(
    parseFrame(JSON.stringify({ ...data, title: "untrusted", arbitrary: 1 })).frame,
    data,
  );
});

test("accepts sensor and timer boundary values and missing echo", () => {
  for (const distance_cm of [2, 3, 5, 200, null]) {
    for (const light of [0, 1023]) {
      for (const uptime_ms of [0, 0xffffffff]) {
        const data = frame({ distance_cm, light, uptime_ms });
        assert.equal(parseFrame(JSON.stringify(data)).ok, true);
      }
    }
  }
});

test("rejects empty, truncated, non-JSON and old firmware debug output", () => {
  for (const line of ["", "  \r\n", "{", "undefined", "CM=3 LIGHT=500", "BOOT", "NaN"]) {
    assert.equal(parseFrame(line).ok, false, line);
  }
  assert.equal(parseFrame("x".repeat(2049)).ok, false);
  for (const line of [undefined, null, 3, {}, []]) {
    assert.equal(parseFrame(line).ok, false);
  }
});

test("rejects wrong root, device and protocol version", () => {
  for (const data of [null, [], 1, "frame", true, {}, frame({ type: "other" }), frame({ v: 2 }), frame({ v: "1" })]) {
    assert.equal(parseFrame(JSON.stringify(data)).ok, false);
  }
});

test("requires a present, numeric in-range distance or explicit null", () => {
  for (const distance_cm of [undefined, -1, 0, 1.99, 200.01, "3", "NaN", "Infinity", {}, []]) {
    assert.equal(parseFrame(JSON.stringify(frame({ distance_cm }))).ok, false);
  }
  // These are valid JSON numbers that overflow JavaScript's numeric range.
  const text = JSON.stringify(frame()).replace('"distance_cm":18.5', '"distance_cm":1e999');
  assert.equal(parseFrame(text).ok, false);
});

test("requires an integer 10-bit light reading", () => {
  for (const light of [undefined, null, -1, 1024, 0.5, "700", false]) {
    assert.equal(parseFrame(JSON.stringify(frame({ light }))).ok, false);
  }
});

test("rejects coerced or missing boolean fields", () => {
  for (const key of ["day", "near", "led"]) {
    for (const value of [undefined, null, 0, 1, "true", "false"]) {
      assert.equal(parseFrame(JSON.stringify(frame({ [key]: value }))).ok, false);
    }
  }
});

test("requires unsigned 32-bit uptime without coercion", () => {
  for (const uptime_ms of [undefined, null, -1, 0.1, 0x100000000, "1234"]) {
    assert.equal(parseFrame(JSON.stringify(frame({ uptime_ms }))).ok, false);
  }
});

test("day and night use the agreed reminder with their respective theme", () => {
  assert.deepEqual(getDisplayState(frame()), {
    theme: "day",
    kind: "clear",
    title: "Please be aware of your surroundings.",
    message: "",
  });
  assert.deepEqual(getDisplayState(frame({ day: false })), {
    theme: "night",
    kind: "clear",
    title: "Please be aware of your surroundings.",
    message: "",
  });
});

test("day and night warnings depend on proximity, independently of LED output", () => {
  for (const led of [false, true]) {
    assert.deepEqual(getDisplayState(frame({ near: true, distance_cm: 2.5, led })), {
      theme: "day",
      kind: "warning",
      title: "Animal nearby. Please be aware of your surroundings.",
      message: "",
    });
    assert.deepEqual(getDisplayState(frame({ near: true, distance_cm: 2.5, day: false, led })), {
      theme: "night",
      kind: "warning",
      title: "Animal nearby. Please be aware of your surroundings.",
      message: "",
    });
  }
});

test("missing echoes preserve the Arduino confirmed warning until it clears proximity", () => {
  for (const day of [true, false]) {
    for (const near of [true, false]) {
      const result = getDisplayState(frame({ distance_cm: null, day, near }));
      assert.equal(result.kind, near ? "warning" : "sensor-error");
      assert.equal(result.theme, day ? "day" : "night");
      assert.equal(result.title, near
        ? "Animal nearby. Please be aware of your surroundings."
        : "Please be aware of your surroundings.");
      assert.equal(result.message, "");
    }
  }
});

test("defensive display derivation does not label malformed distance as clear", () => {
  for (const input of [undefined, null, {}, frame({ distance_cm: NaN }), frame({ distance_cm: Infinity }), frame({ distance_cm: "3" })]) {
    assert.equal(getDisplayState(input).kind, "sensor-error");
  }
});
