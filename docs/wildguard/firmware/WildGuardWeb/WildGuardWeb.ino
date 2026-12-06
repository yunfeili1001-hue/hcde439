// WildGuard v5: two sensor inputs, two LEDs, and a computer warning screen.
// Upload to Arduino Uno / ELEGOO UNO R3. No extra libraries are required.

const byte TRIG_PIN = 7;
const byte ECHO_PIN = 8;
const byte LIGHT_PIN = A0;
const byte LED_1_PIN = 3;
const byte LED_2_PIN = 4;

// Calibrate these constants for the physical model.
const float ENTER_CM = 3.0f;
const float LEAVE_CM = 5.0f;
const float MIN_VALID_CM = 2.0f;
const float MAX_VALID_CM = 200.0f;
const int NIGHT_THRESHOLD = 400;
const int DAY_THRESHOLD = 600;

const unsigned long DISTANCE_INTERVAL_MS = 80;
const unsigned long ECHO_TIMEOUT_US = 18000;
const unsigned long NO_ECHO_OFF_MS = 2000;
const byte LEAVE_CONFIRM_READINGS = 8;
const unsigned long LIGHT_INTERVAL_MS = 20;
const unsigned long REPORT_INTERVAL_MS = 200;

float distanceCm = -1.0f;
int lightValue = 0;
bool isDay = true;
bool objectNear = false;
bool ledOn = false;
byte nearCount = 0;
byte farCount = 0;

unsigned long lastDistance = 0;
unsigned long lastValidEcho = 0;
unsigned long lastLight = 0;
unsigned long lastReport = 0;

float readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  unsigned long duration = pulseIn(ECHO_PIN, HIGH, ECHO_TIMEOUT_US);
  if (duration == 0) return -1.0f;

  float cm = duration * 0.0343f / 2.0f;
  if (cm < MIN_VALID_CM || cm > MAX_VALID_CM) return -1.0f;
  return cm;
}

void updateProximity(unsigned long now) {
  if (distanceCm < 0) {
    // Ignore short echo gaps; the loop clears prolonged missing echoes.
    nearCount = farCount = 0;
    return;
  }

  lastValidEcho = now;
  if (distanceCm <= ENTER_CM) {
    farCount = 0;
    if (nearCount < 2) nearCount++;
    if (nearCount >= 2) objectNear = true;
  } else if (distanceCm >= LEAVE_CM) {
    nearCount = 0;
    if (farCount < LEAVE_CONFIRM_READINGS) farCount++;
    if (farCount >= LEAVE_CONFIRM_READINGS) objectNear = false;
  } else {
    // Between the thresholds, keep the current proximity state.
    nearCount = farCount = 0;
  }
}

void updateLeds(unsigned long /* now */) {
  // Keep both LEDs on while proximity is confirmed, and off otherwise.
  ledOn = objectNear;
  digitalWrite(LED_1_PIN, ledOn ? HIGH : LOW);
  digitalWrite(LED_2_PIN, ledOn ? HIGH : LOW);
}

void reportFrame(unsigned long now) {
  // One complete JSON object per line; never mix in plain debug messages.
  Serial.print(F("{\"type\":\"wildguard\",\"v\":1,\"distance_cm\":"));
  if (distanceCm < 0) Serial.print(F("null"));
  else Serial.print(distanceCm, 1);
  Serial.print(F(",\"light\":"));
  Serial.print(lightValue);
  Serial.print(F(",\"day\":"));
  Serial.print(isDay ? F("true") : F("false"));
  Serial.print(F(",\"near\":"));
  Serial.print(objectNear ? F("true") : F("false"));
  Serial.print(F(",\"led\":"));
  Serial.print(ledOn ? F("true") : F("false"));
  Serial.print(F(",\"uptime_ms\":"));
  Serial.print(now);
  Serial.println(F("}"));
}

void setup() {
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(LIGHT_PIN, INPUT);
  pinMode(LED_1_PIN, OUTPUT);
  pinMode(LED_2_PIN, OUTPUT);
  digitalWrite(TRIG_PIN, LOW);
  digitalWrite(LED_1_PIN, LOW);
  digitalWrite(LED_2_PIN, LOW);

  lightValue = analogRead(LIGHT_PIN);
  isDay = lightValue >= (NIGHT_THRESHOLD + DAY_THRESHOLD) / 2;
  Serial.begin(9600);
}

void loop() {
  unsigned long now = millis();

  if (now - lastLight >= LIGHT_INTERVAL_MS) {
    lastLight = now;
    lightValue = (lightValue * 7L + analogRead(LIGHT_PIN)) / 8;
    if (lightValue >= DAY_THRESHOLD) isDay = true;
    else if (lightValue <= NIGHT_THRESHOLD) isDay = false;
  }

  if (now - lastDistance >= DISTANCE_INTERVAL_MS) {
    lastDistance = now;
    distanceCm = readDistanceCm();
    // pulseIn can wait for up to 18 ms. Refresh time before storing timestamps.
    now = millis();
    updateProximity(now);
  }

  if (now - lastValidEcho >= NO_ECHO_OFF_MS) {
    objectNear = false;
    nearCount = farCount = 0;
  }

  // Light changes the browser's theme, not whether nearby objects trigger LEDs.
  updateLeds(now);

  if (now - lastReport >= REPORT_INTERVAL_MS) {
    lastReport = now;
    reportFrame(now);
  }
}
