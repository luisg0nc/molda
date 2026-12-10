"""The rear wing on two uprights, with an end plate at each tip and a foot under each upright that is bolted to a flat
on the shell's tail.

Drawn in its own frame: the feet stand on z 0, centred on x 0 and y 0, and the car goes toward +x. The section is an
upside-down NACA 4-digit section, turned with its nose down, so that it pushes the tail down. Wing, uprights and feet
are one piece, as are the end plates.
"""

import math
from dataclasses import dataclass

from build123d import Axis, Box, Cylinder, GeomType, Line, Plane, Pos, Spline, extrude, fillet, make_face


@dataclass(frozen=True)
class Params:
    chord: float = 46.0  # assumed: about a fifth of the car's length
    span: float = 128.0  # assumed: wider than the shell, inside the wheels' outer faces
    camber: float = 0.04  # assumed: NACA 4412's camber, as a share of the chord
    camber_at: float = 0.4  # assumed: NACA 4412's place of most camber
    thickness: float = 0.12  # assumed: NACA 4412's thickness, as a share of the chord
    cut: float = 0.9  # assumed: the section ends at this share of NACA's chord, so its trailing edge is blunt and prints
    angle: float = 8.0  # assumed: degrees, nose down
    height: float = 38.0  # assumed: the leading edge over the flats, so that the wing sits above the cab's wake
    upright_gap: float = 32.0  # file body/body.py: the flats for the feet, between their middles
    upright: float = 3.0  # assumed: the uprights' thickness across the car
    upright_length: float = 16.0  # assumed: the uprights' length along the car
    foot: float = 3.0  # assumed: the feet's thickness
    foot_width: float = 10.0  # assumed: the feet's size across the car
    bolt: float = 3.2  # ISO 273: a clearance hole for an M3 screw
    rounding: float = 1.5  # assumed: where an upright meets its foot
    end_plate: float = 2.0  # assumed: five lines of a 0.4 mm nozzle
    end_over: float = 7.0  # assumed: how far an end plate reaches over the wing's top
    end_under: float = 9.0  # assumed: and under its bottom
    points: int = 24  # assumed: points along each side of the section


def section(p):
    """The section's points, each side from the leading edge to the trailing edge: x along the chord (0 at the leading
    edge) and z, before the section is turned and set in place. NACA's section ends in an edge thinner than a nozzle, so
    it is cut short at `cut` and drawn `chord` long: its trailing edge is a flat about 1.4 mm thick."""
    m, at, t, c = p.camber, p.camber_at, p.thickness, p.chord / p.cut
    upper, lower = [], []
    for i in range(p.points + 1):
        s = p.cut * (1 - math.cos(math.pi * i / p.points)) / 2
        half = 5 * t * (0.2969 * math.sqrt(s) - 0.1260 * s - 0.3516 * s**2 + 0.2843 * s**3 - 0.1036 * s**4)
        if s < at:
            mean, slope = m / at**2 * (2 * at * s - s**2), 2 * m / at**2 * (at - s)
        else:
            mean, slope = m / (1 - at) ** 2 * (1 - 2 * at + 2 * at * s - s**2), 2 * m / (1 - at) ** 2 * (at - s)
        turn = math.atan(slope)
        upper.append((c * (s - half * math.sin(turn)), c * (mean + half * math.cos(turn))))
        lower.append((c * (s + half * math.sin(turn)), c * (mean - half * math.cos(turn))))
    return upper, lower


def placed(p, point):
    """A point of the section in the wing's frame: the chord runs back from the leading edge toward -x, upside down,
    turned nose down by `angle` about the leading edge."""
    along, up = point[0], -point[1]
    a = math.radians(p.angle)
    return (p.chord / 2 - along * math.cos(a) + up * math.sin(a), p.height + along * math.sin(a) + up * math.cos(a))


def make_section(p):
    upper, lower = section(p)
    # Upside down, the section's upper side is the wing's lower side.
    under = [placed(p, q) for q in upper]
    over = [placed(p, q) for q in lower]
    return make_face([Spline(*under), Line(under[-1], over[-1]), Spline(*over)])


def make_wing(p):
    # Plane.XZ looks along -y: the section is put at the left end and drawn across to the right.
    wing = extrude(Plane.XZ.offset(-p.span / 2) * make_section(p), amount=p.span)
    # The uprights reach the chord's line over their middle, inside the section along all of their length.
    top = p.height + p.chord / 2 * math.sin(math.radians(p.angle))
    # An end plate at each tip, over the whole section and a little round it.
    xs = [placed(p, q)[0] for q in section(p)[0] + section(p)[1]]
    zs = [placed(p, q)[1] for q in section(p)[0] + section(p)[1]]
    plate = Box(max(xs) - min(xs) + 6, p.end_plate, max(zs) - min(zs) + p.end_over + p.end_under)
    plate = fillet(plate.edges().filter_by(Axis.Y), 3)
    for sy in (-1, 1):
        wing += Pos((max(xs) + min(xs)) / 2 - 1, sy * (p.span / 2 + p.end_plate / 2), (max(zs) + min(zs) + p.end_over - p.end_under) / 2) * plate
    for sy in (-1, 1):
        y = sy * p.upright_gap / 2
        post = Pos(0, y, (p.foot + top) / 2) * Box(p.upright_length, p.upright, top - p.foot)
        foot = Pos(0, y, p.foot / 2) * Box(p.upright_length, p.foot_width, p.foot)
        piece = fillet((post + foot).edges().filter_by(Axis.X).group_by(Axis.Z)[1], p.rounding)
        wing += piece
        wing -= Pos(0, y, p.foot / 2) * Cylinder(p.bolt / 2, p.foot)
    return wing


def assembly(p):
    return {"wing": make_wing(p)}


def tags(p, parts):
    wing = parts["wing"]
    # The two sides of the section are the two faces that run the whole span.
    sides = sorted(wing.faces().filter_by(GeomType.PLANE, reverse=True).filter_by(lambda f: f.center().Z > p.foot + 1), key=lambda f: f.area)[-2:]
    lower, upper = sorted(sides, key=lambda f: f.center().Z)
    feet = wing.faces().filter_by(GeomType.PLANE).filter_by(lambda f: f.normal_at().Z < -0.99 and abs(f.center().Z) < 1e-6)
    right, left = sorted(feet, key=lambda f: f.center().Y)
    return {"wing": {"upper": upper, "lower": lower, "foot_right": right, "foot_left": left}}


def printables(p):
    """As printed: on its feet, with supports under the wing."""
    return {"wing": make_wing(p)}
