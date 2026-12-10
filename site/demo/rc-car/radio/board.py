"""The car's radio: an ESP32-C3-WROOM-02U, the module with a U.FL socket for an outside antenna in place of one on its
board, so that the antenna can run up the mast and out of the shell. It hears the driver's transmitter and passes the
commands to the controller over a serial cable, which also brings it 3.3 V. A red LED says when it is bound.

Symbols, footprints and 3D models come from KiCad's own libraries. It is a demonstration board: it is not routed, and
nobody has had it made.
"""

from pino import Board

R, C = "Device:R", "Device:C"
R0402 = "Resistor_SMD:R_0402_1005Metric"
C0402 = "Capacitor_SMD:C_0402_1005Metric"
C0805 = "Capacitor_SMD:C_0805_2012Metric"

b = Board("radio", layers=2, outline="outline.json")

rx = b.block("rx", "Receiver")
u1 = rx.path("U1", "RF_Module:ESP32-C3-WROOM-02U", "ESP32-C3-WROOM-02U",
             footprint="RF_Module:ESP32-C3-WROOM-02U", hand_fit=True)
c1 = rx.shunt("C1", C, "10uF", footprint=C0805, lcsc="C15850")
c2 = rx.shunt("C2", C, "100nF", footprint=C0402, lcsc="C1525")
r1 = rx.tap("R1", R, "10k", footprint=R0402, lcsc="C25744")
c3 = rx.shunt("C3", C, "1uF", footprint=C0402, lcsc="C52923")

link = b.block("link", "To the controller")
j1 = link.path("J1", "Connector_Generic:Conn_01x04", "Controller",
               footprint="Connector_JST:JST_PH_B4B-PH-K_1x04_P2.00mm_Vertical", hand_fit=True)

bound = b.block("bound", "Bound light")
r2 = bound.path("R2", R, "1k", footprint=R0402, lcsc="C11702")
d1 = bound.shunt("D1", "Device:LED", "red", footprint="LED_SMD:LED_0603_1608Metric", lcsc="C2286")

b.supply("+3V3", j1[1], u1["3V3"], c1[1], c2[1], r1[1], external=True)
b.net("EN", u1["EN"], r1[2], c3[1])
b.net("TXD", u1["IO21/TXD"], j1[3])
b.net("RXD", u1["IO20/RXD"], j1[4])
b.net("BOUND", u1["IO3"], r2[1])
b.net("BOUND_A", r2[2], d1["A"])
b.gnd(j1[2], u1["GND"], c1[2], c2[2], c3[2], d1["K"], external=True)
b.nc_rest(u1)

# The module's courtyard reaches 9.75 mm to each side of its origin, 7.65 mm toward its socket and 7.15 mm away.
b.place(u1, at=(-3, 3.5), rot=0)
b.place(j1, edge="bottom", along=-2)
b.zone("GND", layer="B.Cu")
