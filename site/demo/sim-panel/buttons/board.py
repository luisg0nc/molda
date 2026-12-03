"""The panel's button board: six 12 mm buttons into an ESP32-C3 module, powered over USB-C.

Symbols, footprints and 3D models come from KiCad's own libraries. It is a demonstration board: it is not routed,
and nobody has had it made.
"""

from pino import Board

R, C = "Device:R", "Device:C"
R0402 = "Resistor_SMD:R_0402_1005Metric"
C0402 = "Capacitor_SMD:C_0402_1005Metric"
C0805 = "Capacitor_SMD:C_0805_2012Metric"

b = Board("buttons", layers=2, outline="outline.json")

usb = b.block("usb", "USB power in")
j1 = usb.path("J1", "Connector:USB_C_Receptacle_USB2.0_16P", "USB-C",
              footprint="Connector_USB:USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal", hand_fit=True)
r1 = usb.shunt("R1", R, "5.1k", footprint=R0402, lcsc="C25905")
r2 = usb.shunt("R2", R, "5.1k", footprint=R0402, lcsc="C25905")

reg = b.block("reg", "3V3 regulator")
c1 = reg.shunt("C1", C, "1uF", footprint=C0402, lcsc="C52923")
u2 = reg.path("U2", "Regulator_Linear:AP2112K-3.3", lcsc="C51118",
              why="600 mA from a SOT-23-5, enough for the module")
c2 = reg.shunt("C2", C, "1uF", footprint=C0402, lcsc="C52923")

mcu = b.block("mcu", "Module")
u1 = mcu.path("U1", "RF_Module:ESP32-C3-WROOM-02", "ESP32-C3-WROOM-02",
              footprint="RF_Module:ESP32-C3-WROOM-02", hand_fit=True)
c3 = mcu.shunt("C3", C, "10uF", footprint=C0805, lcsc="C15850")
r3 = mcu.tap("R3", R, "10k", footprint=R0402, lcsc="C25744")
j2 = mcu.path("J2", "Connector_Generic:Conn_01x02", "Serial",
              footprint="Connector_PinHeader_2.54mm:PinHeader_1x02_P2.54mm_Vertical", hand_fit=True)

keys = b.block("keys", "Six buttons")
sw = [
    keys.shunt(f"SW{n}", "Switch:SW_Push", f"B{n}",
               footprint="Button_Switch_THT:SW_PUSH-12mm_Wuerth-430476085716", hand_fit=True)
    for n in range(1, 7)
]

b.supply("VBUS", j1["VBUS"], c1[1], u2["VIN"], u2["EN"], external=True)
b.supply("+3V3", u2["VOUT"], c2[1], u1["3V3"], c3[1], r3[1])
b.net("CC1", j1["CC1"], r1[1])
b.net("CC2", j1["CC2"], r2[1])
b.net("USB_D-", j1["D-"], u1["IO18"])
b.net("USB_D+", j1["D+"], u1["IO19"])
b.net("EN", u1["EN"], r3[2])
b.diff_pair("USB_D+", "USB_D-")
b.net("RXD", u1["IO20/RXD"], j2[1])
b.net("TXD", u1["IO21/TXD"], j2[2])
for n, pin in enumerate(["IO0", "IO1", "IO3", "IO4", "IO5", "IO6"]):
    b.net(f"KEY{n + 1}", u1[pin], sw[n][1])
b.gnd(j1["GND"], j1["SHIELD"], r1[2], r2[2], c1[2], u2["GND"], c2[2], u1["GND"], c3[2],
      *[s[2] for s in sw], external=True)
b.nc(j1["SBU1"], j1["SBU2"])
b.nc_rest(u2)
b.nc_rest(u1)

# The switches' footprints are placed by their first pad; the body's centre is 6.25 mm right and 2.5 mm down of it.
for n, s in enumerate(sw):
    column, row = n % 3, 0 if n < 3 else 1
    centre = (-34 + 24 * column, 13 if row == 0 else -13)
    b.place(s, at=(centre[0] - 6.25, centre[1] + 2.5), rot=0)
b.place(j1, edge="bottom", along=26)
b.place(u1, at=(31, -9), rot=270)
b.place(u2, near=j1, side="left")
b.place(j2, at=(36, 20))
b.zone("GND", layer="B.Cu")
