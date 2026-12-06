import { parseFrame, getDisplayState } from './protocol.mjs';
import { SerialConnection } from './serial.mjs';

const button = document.getElementById('connectButton');
const mode = document.getElementById('mode');
const title = document.getElementById('messageTitle');
const message = document.getElementById('messageText');
const status = document.getElementById('connectionStatus');
const supported = 'serial' in navigator && window.isSecureContext;
let connection = null;
let selecting = false;
let frame = null;
let lastReceived = 0;
let openedAt = 0;
let notice = '';

function text(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function render() {
  const now = performance.now();
  const stale = frame && now - lastReceived > 3000;
  let heading = 'Please be aware of your surroundings.';
  let description = 'Connect your Arduino to start.';
  let label = 'ANIMAL CROSSING ALERT';
  let connectionText = notice || 'Not connected';

  if (connection && frame && !stale) {
    const display = getDisplayState(frame);
    heading = display.title;
    description = display.message;
    label = frame.day ? 'DAYTIME' : 'NIGHTTIME';
    connectionText = 'Arduino connected';
  } else if (connection && stale) {
    heading = 'Sensor data interrupted';
    description = 'Check the USB connection.';
    connectionText = 'No recent data';
  } else if (connection) {
    heading = 'Waiting for sensor data';
    description = 'Keep your Arduino connected by USB.';
    connectionText = openedAt && now - openedAt > 5000
      ? 'No compatible data. Upload WildGuardWeb.ino and reconnect.'
      : 'Port connected · waiting for data';
  }

  document.documentElement.dataset.theme = frame?.day === false ? 'night' : 'day';
  text(mode, label);
  text(title, heading);
  text(message, description);
  message.hidden = !description;
  text(status, selecting ? 'Select your Arduino port…' : connectionText);
  text(button, selecting ? 'Connecting…' : connection ? 'Disconnect' : 'Connect Arduino');
  button.disabled = selecting || !supported;
}

function errorMessage(error) {
  if (error?.name === 'NotFoundError') return 'No device selected. Click Connect Arduino to try again.';
  return 'Connection failed. Close the Arduino Serial Monitor and check your USB cable.';
}

button.addEventListener('click', async () => {
  if (connection) {
    const previous = connection;
    connection = null;
    frame = null;
    notice = 'Disconnected';
    render();
    try { await previous.close(); } catch { notice = 'Disconnected. Check the USB connection.'; }
    render();
    return;
  }
  if (selecting || !supported) return;
  selecting = true;
  frame = null;
  notice = '';
  render();
  let next;
  let closeNotice = '';
  try {
    const port = await navigator.serial.requestPort();
    next = new SerialConnection(port, {
      onLine(line) {
        if (connection !== next) return;
        const result = parseFrame(line);
        if (!result.ok) return;
        frame = result.frame;
        lastReceived = performance.now();
        render();
      },
      onError(error, fatal) {
        if (fatal) closeNotice = errorMessage(error);
      },
      onClose() {
        if (connection !== next) return;
        connection = null;
        frame = null;
        notice = closeNotice || 'Device disconnected. Reconnect your Arduino.';
        render();
      }
    });
    connection = next;
    openedAt = 0;
    await next.open();
    if (connection === next) openedAt = performance.now();
  } catch (error) {
    if (connection === next) connection = null;
    frame = null;
    notice = errorMessage(error);
    if (next) { try { await next.close(); } catch {} }
  } finally {
    selecting = false;
    render();
  }
});

setInterval(() => { if (connection) render(); }, 500);
window.addEventListener('pagehide', () => { if (connection) void connection.close().catch(() => {}); });
if (!supported) notice = 'Open this page in desktop Chrome or Edge using localhost or HTTPS.';
render();
