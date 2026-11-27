
// Set the button input pin.
const int buttonPin = 2;

// Set the potentiometer analog input pin.
const int potPin = A0;

// Set the LED PWM output pin.
const int ledPin = 9;

// Store the current LED power state.
bool ledOn = false;

// Store the LED brightness from 0 to 255.
int brightness = 128;

// Store the previous potentiometer reading.
int lastPotValue = 0;

// Store the last raw button reading.
int lastButtonReading = HIGH;

// Store the stable button state.
int buttonState = HIGH;

// Store the time of the last button change.
unsigned long lastDebounceTime = 0;

// Set the debounce interval to 35 milliseconds.
const unsigned long debounceDelay = 35;

// Store the time of the last serial update.
unsigned long lastSendTime = 0;

// Initialize the Arduino.
void setup() {

  // Configure the button with an internal pull-up resistor.
  pinMode(buttonPin, INPUT_PULLUP);

  // Configure the potentiometer pin as an input.
  pinMode(potPin, INPUT);

  // Configure the LED pin as an output.
  pinMode(ledPin, OUTPUT);

  // Start serial communication at 9600 baud.
  Serial.begin(9600);

  // Limit the serial reading timeout.
  Serial.setTimeout(30);

  // Read the initial potentiometer position.
  lastPotValue = analogRead(potPin);

  // Convert the initial reading into a PWM value.
  brightness = map(lastPotValue, 0, 1023, 0, 255);

  // Turn off the LED at startup.
  analogWrite(ledPin, 0);
}

// Run the main program continuously.
void loop() {

  // Read the current button state.
  int reading = digitalRead(buttonPin);

  // Detect a change in the raw button reading.
  if (reading != lastButtonReading) {

    // Restart the debounce timer.
    lastDebounceTime = millis();
  }

  // Check whether the button reading is stable.
  if (millis() - lastDebounceTime >= debounceDelay) {

    // Detect a change in the stable button state.
    if (reading != buttonState) {

      // Update the stable button state.
      buttonState = reading;

      // Check whether the button has been pressed.
      if (buttonState == LOW) {

        // Toggle the LED between on and off.
        ledOn = !ledOn;
      }
    }
  }

  // Save the current raw button reading.
  lastButtonReading = reading;

  // Read the potentiometer from 0 to 1023.
  int potValue = analogRead(potPin);

  // Ignore small fluctuations in the analog reading.
  if (abs(potValue - lastPotValue) >= 8) {

    // Convert the 10-bit reading into an 8-bit PWM value.
    brightness = map(potValue, 0, 1023, 0, 255);

    // Save the new potentiometer position.
    lastPotValue = potValue;
  }

  // Check whether a command has arrived from the webpage.
  if (Serial.available() > 0) {

    // Read the command until a newline is received.
    String command = Serial.readStringUntil('\n');

    // Remove unnecessary whitespace.
    command.trim();

    // Check for the turn-on command.
    if (command == "ON") {

      // Turn on the LED.
      ledOn = true;
    }

    // Check for the turn-off command.
    else if (command == "OFF") {

      // Turn off the LED.
      ledOn = false;
    }

    // Check for a brightness command.
    else if (command.startsWith("B:")) {

      // Extract and limit the brightness to the PWM range.
      brightness = constrain(command.substring(2).toInt(), 0, 255);
    }
  }

  // Apply the selected brightness when the LED is on.
  if (ledOn) {

    // Control the LED brightness using PWM.
    analogWrite(ledPin, brightness);
  }

  // Check whether the LED should be off.
  else {

    // Set the PWM output to zero.
    analogWrite(ledPin, 0);
  }

  // Send updated data every 100 milliseconds.
  if (millis() - lastSendTime >= 100) {

    // Send the physical button state.
    Serial.print(buttonState == LOW ? 1 : 0);

    // Separate the data values with a comma.
    Serial.print(",");

    // Send the raw potentiometer reading.
    Serial.print(potValue);

    // Separate the data values with a comma.
    Serial.print(",");

    // Send the current LED power state.
    Serial.print(ledOn ? 1 : 0);

    // Separate the data values with a comma.
    Serial.print(",");

    // Send the current LED brightness.
    Serial.println(brightness);

    // Update the serial transmission timer.
    lastSendTime = millis();
  }
}
