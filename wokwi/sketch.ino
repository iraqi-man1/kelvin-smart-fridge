/*
  Kelvin smart fridge - Wokwi simulation (EEE511 Assignment 2)

  Sensors   : DHT22 (air temperature + humidity), MQ-2 gas sensor (spoilage gas),
              NTC probe (food-core temperature), door switch (open / closed)
  Actuators : green / yellow / red LEDs (status) and a buzzer (alarm)
  Platform  : ThingSpeak, over HTTP (one update every 20 s)

  Pins: DHT22 SDA 15 | MQ-2 AOUT 34 | NTC OUT 35 | door switch 27
        LEDs green 26, yellow 25, red 33 | buzzer 32
*/
#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <math.h>

// ---- Network and platform (Wokwi's virtual Wi-Fi needs no password) ----
const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASS = "";
const char* TS_API_KEY = "YOUR_THINGSPEAK_WRITE_API_KEY";   // channel > API Keys > Write API Key
const char* TS_URL = "http://api.thingspeak.com/update";

// ---- Pins ----
const int PIN_DHT = 15, PIN_GAS = 34, PIN_NTC = 35, PIN_DOOR = 27;
const int PIN_LED_G = 26, PIN_LED_Y = 25, PIN_LED_R = 33, PIN_BUZZ = 32;

// ---- Limits for food storage (same idea as the Kelvin dashboard limits) ----
const float TEMP_WARN = 8.0,  TEMP_ALARM = 10.0;    // degrees C, fridge air
const float HUM_WARN  = 80.0;                        // % relative humidity
const float GAS_WARN  = 800,  GAS_ALARM = 1500;      // gas index (ppm-like)
const unsigned long DOOR_WARN_MS = 15000, DOOR_ALARM_MS = 30000;

const unsigned long SAMPLE_MS = 2000;                // read sensors
const unsigned long UPLOAD_MS = 20000;               // ThingSpeak free tier: at least 15 s apart

DHT dht(PIN_DHT, DHT22);

float airC = NAN, humidity = NAN, coreC = NAN, gasPpm = 0;
bool doorOpen = false;
unsigned long doorOpenedAt = 0, doorOpenTotalS = 0, lastSample = 0, lastUpload = 0;
int status = 0;   // 0 = OK, 1 = warning, 2 = alarm

// NTC 10k, beta 3950, read through a 10k divider (the wiring Wokwi's part uses).
float readNtcC() {
  const float BETA = 3950.0;
  int raw = analogRead(PIN_NTC);
  if (raw <= 0 || raw >= 4095) return NAN;
  return 1.0 / (log(1.0 / (4095.0 / raw - 1.0)) / BETA + 1.0 / 298.15) - 273.15;
}

// MQ-2 analog output 0..3.3 V mapped to a 400..5000 ppm-like index (a real sensor needs calibration).
float readGasPpm() {
  return 400.0 + analogRead(PIN_GAS) / 4095.0 * 4600.0;
}

void connectWifi() {
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to Wi-Fi");
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) { delay(250); Serial.print('.'); }
  Serial.println(WiFi.status() == WL_CONNECTED ? " connected" : " FAILED (will retry)");
}

void evaluate() {
  unsigned long openMs = doorOpen ? millis() - doorOpenedAt : 0;
  status = 0;
  if (airC > TEMP_WARN || humidity > HUM_WARN || gasPpm > GAS_WARN || openMs > DOOR_WARN_MS) status = 1;
  if (airC > TEMP_ALARM || gasPpm > GAS_ALARM || openMs > DOOR_ALARM_MS) status = 2;
  digitalWrite(PIN_LED_G, status == 0);
  digitalWrite(PIN_LED_Y, status == 1);
  digitalWrite(PIN_LED_R, status == 2);
  if (status == 2) tone(PIN_BUZZ, 2000); else noTone(PIN_BUZZ);
}

void sample() {
  float t = dht.readTemperature(), h = dht.readHumidity();
  if (!isnan(t)) airC = t;
  if (!isnan(h)) humidity = h;
  coreC = readNtcC();
  gasPpm = readGasPpm();

  bool open = digitalRead(PIN_DOOR) == HIGH;            // pull-up: switch to GND = closed
  if (open && !doorOpen) doorOpenedAt = millis();
  if (!open && doorOpen) doorOpenTotalS += (millis() - doorOpenedAt) / 1000;
  doorOpen = open;

  evaluate();
  // CSV line: easy to paste into a spreadsheet for the report.
  Serial.printf("%lu,%.1f,%.1f,%.1f,%.0f,%d,%d\n", millis() / 1000, airC, humidity, coreC, gasPpm, doorOpen, status);
}

void upload() {
  if (WiFi.status() != WL_CONNECTED) { connectWifi(); return; }
  unsigned long doorS = doorOpenTotalS + (doorOpen ? (millis() - doorOpenedAt) / 1000 : 0);
  String url = String(TS_URL) + "?api_key=" + TS_API_KEY +
               "&field1=" + String(airC, 1) + "&field2=" + String(humidity, 1) +
               "&field3=" + String(gasPpm, 0) + "&field4=" + String(coreC, 1) +
               "&field5=" + String(doorS) + "&field6=" + String(status);
  HTTPClient http;
  http.begin(url);
  int code = http.GET();                                 // ThingSpeak answers with the new entry id (0 = rejected)
  Serial.printf("ThingSpeak: HTTP %d, entry %s\n", code, code > 0 ? http.getString().c_str() : "-");
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_DOOR, INPUT_PULLUP);
  pinMode(PIN_LED_G, OUTPUT); pinMode(PIN_LED_Y, OUTPUT); pinMode(PIN_LED_R, OUTPUT); pinMode(PIN_BUZZ, OUTPUT);
  dht.begin();
  Serial.println("Kelvin smart fridge");
  Serial.println("uptime_s,air_C,humidity_pct,core_C,gas_ppm,door_open,status");
  connectWifi();
}

void loop() {
  unsigned long now = millis();
  if (now - lastSample >= SAMPLE_MS) { lastSample = now; sample(); }
  if (now - lastUpload >= UPLOAD_MS) { lastUpload = now; upload(); }
}
