"""The car's lights: two white 3 mm LEDs, bent to look ahead over the front bumper, in series from the battery through
a resistor, and a 2N7002 that the controller switches them with. Every part is soldered by hand.

At 8.4 V, a full 2S pack, and about 3.1 V across each LED, 150 ohm lets about 15 mA through. Symbols, footprints and 3D
models come from KiCad's own libraries. It is a demonstration board: it is not routed, and nobody has had it made.
"""

from pino import Board

R, R0805 = "Device:R", "Resistor_SMD:R_0805_2012Metric"
LED = "LED_THT:LED_D3.0mm_Horizontal_O1.27mm_Z2.0mm"

b = Board("lights", layers=2, outline="outline.json")

lamp = b.block("lamp", "Headlights")
j1 = lamp.path("J1", "Connector_Generic:Conn_01x03", "Controller",
               footprint="Connector_JST:JST_PH_B3B-PH-K_1x03_P2.00mm_Vertical", hand_fit=True)
r1 = lamp.path("R1", R, "150", footprint=R0805, hand_fit=True)
d1 = lamp.path("D1", "Device:LED", "white", footprint=LED, hand_fit=True)
d2 = lamp.path("D2", "Device:LED", "white", footprint=LED, hand_fit=True)
q1 = lamp.path("Q1", "Transistor_FET:2N7002", "2N7002", footprint="Package_TO_SOT_SMD:SOT-23", hand_fit=True)
r2 = lamp.shunt("R2", R, "100k", footprint=R0805, hand_fit=True)

b.supply("VBAT", j1[1], r1[1], external=True, symbol="power:+BATT")
b.net("LAMP_A", r1[2], d1["A"])
b.net("LAMP_MID", d1["K"], d2["A"])
b.net("LAMP_K", d2["K"], q1["D"])
b.net("LIGHTS", j1[2], q1["G"], r2[1])
b.gnd(j1[3], q1["S"], r2[2], external=True)

# Each LED's body reaches 7 mm ahead of its pads, toward +x with this turn, to the board's front edge.
b.place(d1, at=(-1, 8), rot=90)
b.place(d2, at=(-1, -8), rot=90)
b.place(j1, edge="left", center=True)
b.zone("GND", layer="B.Cu")
