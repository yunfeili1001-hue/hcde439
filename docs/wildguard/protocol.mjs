/**
 * WildGuard v1 newline-delimited serial protocol.
 * This module has no browser dependencies, so the same validation can be tested
 * without connecting an Arduino or requesting a serial port.
 */

const MAX_LINE_LENGTH = 2048;
const UINT32_MAX = 0xffffffff;

const invalid = (error) => ({ ok: false, error });

/** Parse one complete serial line. Never evaluates code or trusts debug text. */
export function parseFrame(line) {
  if (typeof line !== "string") {
    return invalid("Serial frame must be a text line.");
  }

  // trim() removes CR/LF, whitespace and a UTF-8 BOM decoded as U+FEFF.
  const text = line.trim();
  if (!text) return invalid("Empty serial line.");
  if (text.length > MAX_LINE_LENGTH) {
    return invalid("Serial frame is too long.");
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return invalid("Expected WildGuard JSON; upload the new firmware.");
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return invalid("Serial frame must be a JSON object.");
  }
  if (data.type !== "wildguard" || data.v !== 1) {
    return invalid("Expected WildGuard protocol version 1.");
  }

  const distance = data.distance_cm;
  if (
    distance !== null &&
    (typeof distance !== "number" ||
      !Number.isFinite(distance) ||
      distance < 2 ||
      distance > 200)
  ) {
    return invalid("distance_cm must be null or a number from 2 to 200.");
  }
  if (!Number.isInteger(data.light) || data.light < 0 || data.light > 1023) {
    return invalid("light must be an integer from 0 to 1023.");
  }
  if (
    typeof data.day !== "boolean" ||
    typeof data.near !== "boolean" ||
    typeof data.led !== "boolean"
  ) {
    return invalid("day, near and led must be booleans.");
  }
  if (
    !Number.isInteger(data.uptime_ms) ||
    data.uptime_ms < 0 ||
    data.uptime_ms > UINT32_MAX
  ) {
    return invalid("uptime_ms must be an unsigned 32-bit integer.");
  }

  // Copy only the public contract. Unknown properties never become UI state.
  return {
    ok: true,
    frame: {
      type: "wildguard",
      v: 1,
      distance_cm: distance,
      light: data.light,
      day: data.day,
      near: data.near,
      led: data.led,
      uptime_ms: data.uptime_ms,
    },
  };
}

/** Derive readable UI content from an already validated sensor frame. */
export function getDisplayState(frame) {
  const theme = frame?.day === false ? "night" : "day";
  const distance = frame?.distance_cm;

  // Keep the Arduino's confirmed proximity warning through short echo gaps.
  if (
    typeof distance !== "number" ||
    !Number.isFinite(distance) ||
    distance < 2 ||
    distance > 200
  ) {
    return {
      theme,
      kind: frame?.near === true ? "warning" : "sensor-error",
      title: frame?.near === true
        ? "Animal nearby. Please be aware of your surroundings."
        : "Please be aware of your surroundings.",
      message: "",
    };
  }

  if (frame.near) {
    return {
      theme,
      kind: "warning",
      title: "Animal nearby. Please be aware of your surroundings.",
      message: "",
    };
  }

  return {
    theme,
    kind: "clear",
    title: "Please be aware of your surroundings.",
    message: "",
  };
}
