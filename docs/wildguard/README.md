# WildGuard

A single English warning screen connected to Arduino over USB. Daytime uses a white background with black text; nighttime uses a black background with white text. A nearby object triggers the warning and keeps both LEDs continuously on in either mode. The LEDs turn off when the object leaves.

## Run

1. Open `firmware/WildGuardWeb/WildGuardWeb.ino` in Arduino IDE and upload it to your Uno.
2. Close Arduino Serial Monitor and Serial Plotter. Keep the USB data cable connected.
3. In Finder, double-click `启动网页.command`. It starts the local server and opens Chrome. Keep its Terminal window open while using the page. Alternatively, run `python3 -m http.server 8765 --bind 127.0.0.1` in this folder.
4. The address is `http://localhost:8765/`. Click **Connect Arduino** and select the Uno port. If a chat file link opens the launcher as text, locate it in Finder to run it.

Keep all files in this folder together. Open through localhost or HTTPS; opening the HTML directly does not load the modules. The old servo test program is not compatible with this page.

## Wiring and settings

TRIG → D7, ECHO → D8, light divider → A0, LEDs → D3 and D4 (each with its own 220Ω resistor). The light divider is 5V → photoresistor → A0 → 10kΩ → GND. All grounds are connected. USB powers the circuit.

Default proximity thresholds are 3cm to enter and 5cm to leave. Two close readings activate the LEDs; eight consecutive far readings turn them off. Short missing-echo gaps preserve the previous proximity state. After 2 seconds without a valid echo the LEDs turn off. A soft target that produces no echoes can also time out; a flat background within 5–200cm helps confirm departure. Light thresholds are 400 for night and 600 for day. Adjust the constants in the Arduino program for your room. The HC-SR04 cannot reliably measure objects closer than approximately 2cm.

Firmware sends one WildGuard v1 JSON line every 200ms at 9600 baud. Missing distance, stale data, and disconnection show an unavailable message. The sensor detects objects; it does not identify animals.

The page is saved locally under `docs/wildguard/`; it has not been published. Protocol and serial tests run with `node --test protocol.test.mjs serial.test.mjs`. Host tests do not replace Arduino compilation and physical testing.
