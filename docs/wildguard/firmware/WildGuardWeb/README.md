# WildGuardWeb firmware

Open `WildGuardWeb.ino` in Arduino IDE, select **Arduino Uno** and the connected port, then upload. No additional libraries are needed. This sketch replaces the old servo program; it has no servo or buzzer output.

| Function | Uno pin |
|---|---|
| HC-SR04 TRIG | D7 |
| HC-SR04 ECHO | D8 |
| Photoresistor divider junction | A0 |
| LED 1 through its own 220Ω resistor | D3 |
| LED 2 through its own 220Ω resistor | D4 |

Both LEDs stay continuously on whenever a nearby object is confirmed, in either lighting mode, and turn off when it leaves. The light sensor selects the browser's daytime or nighttime theme and wording.

Defaults: two consecutive readings at or below **3 cm** trigger proximity. Once triggered, the warning stays on until eight consecutive valid readings at or above **5 cm** confirm departure (approximately 0.6 seconds). Invalid echoes shorter than 2 seconds preserve the last confirmed state and reset the departure count. Two seconds without any valid echo clear the warning. This is a timeout policy, not proof of departure; a soft target that produces no echoes can also time out. Place a flat background within the valid 5–200 cm range behind the target for a reliable departure reading. Distances below 2 cm or above 200 cm are invalid. Keep a target about 2–3 cm in front of the ultrasonic transducers rather than touching them.

Light readings are smoothed. Values at or below **400** select night; values at or above **600** select day; the intermediate band preserves the previous mode. At startup only, the midpoint 500 chooses the initial mode. Use actual bright and covered readings to calibrate these thresholds.

The sketch sends one JSON object every 200 ms at **9600 baud**:

```json
{"type":"wildguard","v":1,"distance_cm":2.7,"light":670,"day":true,"near":true,"led":true,"uptime_ms":4800}
```

`distance_cm` is `null` when the most recent measurement is invalid or times out. `near` is the confirmed proximity state; `led` is the current commanded LED phase. These can briefly differ from a single invalid distance sample while the timeout filter expires. The `led` field does not measure the physical LED. All other fields use the types shown above.

After uploading, **close Arduino IDE's Serial Monitor** before connecting the browser; both cannot use the same port simultaneously. Keep the USB data cable connected to the computer. The browser must receive this version's JSON protocol, rather than old `CM=...` logs.
