#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_INA219.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <OneWire.h>
#include <DallasTemperature.h>

const char* WIFI_SSID = "A56 de Dulce Aurora";
const char* WIFI_PASSWORD = "Memories20";
const char* MQTT_BROKER = "10.47.57.74";

// Pin de control para la base del transistor TIP31C (bomba de agua)
const int PIN_BOMBA = 14;

OneWire oneWire(33);
DallasTemperature sensors(&oneWire);
Adafruit_INA219 ina219;
WiFiClient espClient;
PubSubClient mqtt(espClient);

bool inaOk = false;
bool bombaActiva = false;
volatile unsigned long pulsosVib = 0;
unsigned long ultimoEnvio = 0;

void IRAM_ATTR contarVib() { pulsosVib++; }

// Arranque y apagado suave por PWM para evitar picos inductivos en la bomba
void controlarBomba(bool encender) {
  if (encender == bombaActiva) return;
  bombaActiva = encender;
  if (encender) {
    for (int d = 0; d <= 255; d += 15) {
      analogWrite(PIN_BOMBA, d);
      delay(12);
    }
    analogWrite(PIN_BOMBA, 255);
    Serial.println("[BOMBA] ENCENDIDA (GPIO 14)");
  } else {
    for (int d = 255; d >= 0; d -= 15) {
      analogWrite(PIN_BOMBA, d);
      delay(12);
    }
    analogWrite(PIN_BOMBA, 0);
    Serial.println("[BOMBA] APAGADA (GPIO 14)");
  }
}

// Callback que recibe comandos MQTT desde el backend
void alRecibirMensaje(char* topic, byte* payload, unsigned int length) {
  String msg = "";
  for (unsigned int i = 0; i < length; i++) {
    msg += (char)payload[i];
  }
  msg.trim();
  msg.toUpperCase();

  if (String(topic) == "motor-monitor/control") {
    if (msg == "ON" || msg.indexOf("TRUE") >= 0) {
      controlarBomba(true);
    } else if (msg == "OFF" || msg.indexOf("FALSE") >= 0) {
      controlarBomba(false);
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(2, OUTPUT);
  pinMode(32, OUTPUT);
  digitalWrite(32, HIGH);

  // Bomba apagada por seguridad al iniciar la ESP32
  pinMode(PIN_BOMBA, OUTPUT);
  analogWrite(PIN_BOMBA, 0);

  pinMode(35, INPUT);
  attachInterrupt(digitalPinToInterrupt(35), contarVib, RISING);
  sensors.begin();
  sensors.setResolution(12);
  Wire.begin(26, 27);
  inaOk = ina219.begin(&Wire);
  Serial.printf("[INA219] Estado: %s\n", inaOk ? "OK (0x40)" : "NO DETECTADO");

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.println("\n[WiFi OK]");

  mqtt.setServer(MQTT_BROKER, 1883);
  mqtt.setCallback(alRecibirMensaje);
}

void loop() {
  if (!mqtt.connected()) {
    while (!mqtt.connected()) {
      if (mqtt.connect("esp32-motor-01")) {
        // Suscripción al tema de control de la bomba
        mqtt.subscribe("motor-monitor/control");
        Serial.println("[MQTT] Suscrito a motor-monitor/control");
        break;
      }
      delay(2000);
    }
  }
  mqtt.loop();

  if (millis() - ultimoEnvio >= 2000) {
    ultimoEnvio = millis();
    noInterrupts(); unsigned long p = pulsosVib; pulsosVib = 0; interrupts();
    int vib = min(100, (int)(p * 3));
    sensors.requestTemperatures();
    float t = sensors.getTempCByIndex(0);
    float currA = inaOk ? max(0.0f, ina219.getCurrent_mA() / 1000.0f) : 0.0f;

    JsonDocument doc;
    doc["deviceId"] = "esp32-motor-01";
    doc["temperature"] = (t == DEVICE_DISCONNECTED_C) ? -127.0 : round(t * 100.0) / 100.0;
    doc["vibration"] = vib;
    doc["pumpActive"] = bombaActiva;
    if (inaOk) {
      doc["current"] = round(currA * 1000.0) / 1000.0;
      doc["currentAvailable"] = true;
    } else {
      doc["current"] = nullptr;
      doc["currentAvailable"] = false;
    }

    char buf[260];
    serializeJson(doc, buf);
    if (mqtt.publish("motor-monitor/measurements", buf)) {
      digitalWrite(2, !digitalRead(2));
      Serial.printf("[MQTT ENVIADO] %s\n", buf);
    }
  }
}