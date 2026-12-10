"""The car's controller: an ESP32-C3 module that takes the driver's commands from the radio board, a DRV8837 H-bridge
for the drive motor, a 3.3 V regulator, and connectors for a 2S LiPo battery, the motor, the steering servo, the radio
(serial, and its 3.3 V) and the lights.

The servo is a high-voltage one, run straight from the battery. Symbols, footprints and 3D models come from KiCad's
own libraries. It is a demonstration board: it is not routed, and nobody has had it made.
"""

from pino import Board

R, C = "Device:R", "Device:C"
R0402 = "Resistor_SMD:R_0402_1005Metric"
C0402 = "Capacitor_SMD:C_0402_1005Metric"
C0805 = "Capacitor_SMD:C_0805_2012Metric"
TWO, THREE, FOUR = "Connector_Generic:Conn_01x02", "Connector_Generic:Conn_01x03", "Connector_Generic:Conn_01x04"
HEADER3 = "Connector_PinHeader_2.54mm:PinHeader_1x03_P2.54mm_Vertical"
PH3 = "Connector_JST:JST_PH_B3B-PH-K_1x03_P2.00mm_Vertical"
PH4 = "Connector_JST:JST_PH_B4B-PH-K_1x04_P2.00mm_Vertical"

b = Board("controller", layers=2, outline="outline.json")

power = b.block("power", "Battery in and 3V3 regulator")
j1 = power.path("J1", TWO, "2S LiPo", footprint="Connector_AMASS:AMASS_XT30U-M_1x02_P5.0mm_Vertical", hand_fit=True)
c1 = power.shunt("C1", C, "10uF", footprint=C0805, lcsc="C15850")
u3 = power.path("U3", "Regulator_Linear:AMS1117-3.3", "AMS1117-3.3", lcsc="C6186")
c2 = power.shunt("C2", C, "22uF", footprint=C0805, lcsc="C45783")

mcu = b.block("mcu", "Module")
u1 = mcu.path("U1", "RF_Module:ESP32-C3-WROOM-02", "ESP32-C3-WROOM-02",
              footprint="RF_Module:ESP32-C3-WROOM-02", hand_fit=True)
c3 = mcu.shunt("C3", C, "10uF", footprint=C0805, lcsc="C15850")
r1 = mcu.tap("R1", R, "10k", footprint=R0402, lcsc="C25744")
c4 = mcu.shunt("C4", C, "1uF", footprint=C0402, lcsc="C52923")
j4 = mcu.path("J4", FOUR, "Radio", footprint=PH4, hand_fit=True)
j5 = mcu.path("J5", THREE, "Lights", footprint=PH3, hand_fit=True)

drive = b.block("drive", "Motor driver")
u2 = drive.path("U2", "Driver_Motor:DRV8837", "DRV8837", lcsc="C39159",
                why="a small 1.8 A H-bridge for the one drive motor, with its motor supply up to 11 V")
c5 = drive.shunt("C5", C, "10uF", footprint=C0805, lcsc="C15850")
c6 = drive.shunt("C6", C, "100nF", footprint=C0402, lcsc="C1525")
c7 = drive.shunt("C7", C, "100nF", footprint=C0402, lcsc="C1525")
r2 = drive.tap("R2", R, "10k", footprint=R0402, lcsc="C25744")
j2 = drive.path("J2", TWO, "Motor", footprint="Connector_JST:JST_PH_B2B-PH-K_1x02_P2.00mm_Vertical", hand_fit=True)

steer = b.block("steer", "Steering servo")
j3 = steer.path("J3", THREE, "Servo", footprint=HEADER3, hand_fit=True)

# DRV8837, by pin number: 1 VM, 2 OUT1, 3 OUT2, 4 GND, 5 IN2, 6 IN1, 7 nSLEEP, 8 VCC, 9 the pad under it.
b.supply("VBAT", j1[1], c1[1], u3["VI"], u2[1], c5[1], c6[1], j3[2], j5[1], external=True, symbol="power:+BATT")
b.supply("+3V3", u3["VO"], c2[1], u1["3V3"], c3[1], r1[1], u2[8], c7[1], r2[1], j4[1])
b.net("EN", u1["EN"], r1[2], c4[1])
b.net("SLEEP", u2[7], r2[2])
b.net("IN1", u2[6], u1["IO4"])
b.net("IN2", u2[5], u1["IO5"])
b.net("MOTOR_A", u2[2], j2[1])
b.net("MOTOR_B", u2[3], j2[2])
b.net("SERVO", u1["IO10"], j3[1])
# The radio's TX is the controller's RX, and the other way round.
b.net("RXD", u1["IO20/RXD"], j4[3])
b.net("TXD", u1["IO21/TXD"], j4[4])
b.net("LIGHTS", u1["IO0"], j5[2])
b.gnd(j1[2], c1[2], u3["GND"], c2[2], u1["GND"], c3[2], c4[2], j4[2], j5[3],
      u2[4], u2[9], c5[2], c6[2], c7[2], j3[3], external=True)
b.nc_rest(u1)

b.place(j1, edge="left", center=True)
# The module's courtyard reaches 7.15 mm below its origin and 18.35 mm above it, and 14.25 mm to each side.
b.place(u1, at=(10, -2), rot=0)
b.place(u3, at=(-14, -9))
b.place(u2, at=(-12, 8))
b.place(j2, edge="top", along=-12)
b.place(j3, edge="bottom", along=6)
b.place(j4, edge="right", along=-10)
b.place(j5, edge="bottom", along=-20)
b.label(j1, side="right")
b.zone("GND", layer="B.Cu")
