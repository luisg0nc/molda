"""The car's four wheels, each a tyre on a six-window rim, one printed piece: the tyre in TPU would be a second print,
and here it is drawn on the rim as one solid so that a flow study can mesh the wheel.

Drawn in the car's frame: the front toward +x, the road at z 0, each wheel standing on it. A wheel's outer face looks
away from the car.
"""

import math
from dataclasses import dataclass

from build123d import Box, Cylinder, GeomType, Pos, Rot, fillet


@dataclass(frozen=True)
class Params:
    radius: float = 27.0  # assumed: a 54 mm wheel, as a 1:18 buggy runs
    width: float = 24.0  # assumed: as a 1:18 buggy runs
    tyre_inner: float = 17.5  # assumed: where the tyre meets the rim
    shoulder: float = 4.0  # assumed: the tyre's rounded shoulder
    groove: float = 1.4  # assumed: the depth of the tread's grooves
    groove_width: float = 1.6  # assumed
    groove_at: float = 5.0  # assumed: the two round grooves, from the tyre's middle
    lugs: int = 18  # assumed: grooves across the tread
    lug_width: float = 2.4  # assumed
    lip: float = 2.5  # assumed: the rim's lip, inside the tyre
    disc: float = 2.4  # assumed: the rim's face
    dish: float = 4.0  # assumed: how far the rim's face sits in from the tyre's outer side
    hub: float = 6.0  # assumed: the hub's radius
    bore: float = 2.6  # derived: a 5 mm axle with 0.1 mm per side
    windows: int = 6  # assumed
    window: float = 3.4  # assumed: each window's radius
    window_at: float = 11.0  # assumed: the windows' circle
    wheelbase: float = 150.0  # assumed: as a 1:18 buggy
    front_axle: float = 78.0  # derived: the axles stand about the car's middle, a little forward
    track: float = 120.0  # assumed: between the wheels' middles


def make_wheel(p):
    """One wheel about the y axis, its outer side toward +y, centred on the origin."""
    half = p.width / 2
    tyre = Cylinder(p.radius, p.width) - Cylinder(p.tyre_inner, p.width)
    tyre = fillet(tyre.edges().filter_by(GeomType.CIRCLE).filter_by(lambda e: e.radius > p.radius - 0.1), p.shoulder)
    for side in (-1, 1):
        ring = Cylinder(p.radius + 1, p.groove_width) - Cylinder(p.radius - p.groove, p.groove_width)
        tyre -= Pos(0, 0, side * p.groove_at) * ring
    for i in range(p.lugs):
        turn = 360 * i / p.lugs
        lug = Pos(p.radius, 0, 0) * Box(2 * p.groove, p.lug_width, p.width - 2 * p.shoulder)
        tyre -= Rot(0, 0, turn) * lug
    rim = Cylinder(p.tyre_inner + 0.5, p.width - 2) - Cylinder(p.tyre_inner - p.lip, p.width - 2)
    face_at = half - p.dish - p.disc / 2
    rim += Pos(0, 0, face_at) * Cylinder(p.tyre_inner - p.lip + 0.5, p.disc)
    rim += Pos(0, 0, -1) * Cylinder(p.hub, p.width - 4)
    for i in range(p.windows):
        a = math.radians(360 * i / p.windows + 30)
        rim -= Pos(p.window_at * math.cos(a), p.window_at * math.sin(a), face_at) * Cylinder(p.window, p.disc + 1)
    wheel = tyre + rim
    wheel -= Cylinder(p.bore, p.width + 2)
    # The axis was z: turn it to y, the outer side to +y.
    return Rot(-90, 0, 0) * wheel


def assembly(p):
    rear = p.front_axle - p.wheelbase
    wheels = {}
    for name, x in (("front", p.front_axle), ("rear", rear)):
        for side, y in (("left", p.track / 2), ("right", -p.track / 2)):
            one = make_wheel(p)
            if y < 0:
                one = Rot(0, 0, 180) * one
            wheels[f"{name}_{side}"] = Pos(x, y, p.radius) * one
    return wheels
