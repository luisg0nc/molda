"""The car's chassis: a printed plate with its bulkheads, shock towers, bumpers and gearbox case in one piece, four
printed A-arms with their hub carriers, and the bought parts it carries.

Drawn in the car's frame: the front toward +x, the road at z 0. The front arms hinge on the front bulkhead and the rear
ones on the gearbox case; each hub carrier has a 5 mm stub axle for its wheel. The bought parts are drawn as simple
bodies from their makers' usual sizes: a 2S LiPo pack, a 370 motor, a micro servo, four oil shocks and the antenna's
tube.
"""

import math
from dataclasses import dataclass

from build123d import (
    Axis,
    Box,
    Cylinder,
    GeomType,
    Line,
    Plane,
    Polyline,
    Pos,
    Rot,
    Vector,
    extrude,
    fillet,
    make_face,
)


@dataclass(frozen=True)
class Params:
    under: float = 8.0  # assumed: the plate's underside over the road
    plate: float = 3.0  # assumed: stiff enough in PETG at this size
    # The plate seen from above, as (x, half-width) from the back to the front. Assumed.
    outline: tuple = ((-104.0, 26.0), (-94.0, 34.0), (-62.0, 47.0), (42.0, 47.0), (72.0, 38.0), (96.0, 24.0), (104.0, 18.0))
    front_axle: float = 78.0  # file wheels/wheels.py
    rear_axle: float = -72.0  # file wheels/wheels.py
    axle_z: float = 27.0  # file wheels/wheels.py: the wheel's radius
    wheel_inside: float = 48.0  # file wheels/wheels.py: the wheels' inner faces, from the middle
    axle: float = 2.5  # assumed: a 5 mm stub axle
    bulkhead: tuple = (66.0, 96.0, 12.0, 21.0)  # assumed: x from, x to, half-width, top
    gearbox: tuple = (-88.0, -58.0, 20.0, 38.0)  # assumed: x from, x to, half-width, top
    tower: float = 4.0  # assumed: the towers' thickness
    tower_top: float = 52.0  # assumed
    tower_half: float = 38.0  # assumed: the towers' half-width at the top
    front_tower_x: float = 91.0  # assumed: ahead of the shell's nose
    rear_tower_x: float = -89.5  # assumed: behind the gearbox
    bumper_front: tuple = (93.0, 113.0, 28.0, 20.0)  # assumed: x from, x to, half-width, top
    bumper_rear: tuple = (-112.0, -100.0, 26.0, 17.0)  # assumed
    arm: float = 5.0  # assumed: the arms' thickness
    arm_z: float = 14.0  # assumed: the arms' underside
    arm_spread: float = 11.0  # assumed: half the distance between an arm's two hinges, along the car
    carrier: float = 4.0  # assumed: the hub carrier's thickness across the car
    gap: float = 0.5  # assumed: between moving printed pieces
    post: float = 5.0  # assumed: board posts over the plate
    lights_post: float = 3.0  # assumed: the light bar's posts over the bumper
    controller_at: tuple = (8.0, -22.0)  # file molda.json: the controller's middle
    controller_mounts: tuple = ((-28.0, -16.0), (28.0, -16.0), (-28.0, 16.0), (28.0, 16.0))  # file controller/outline.json
    radio_at: tuple = (48.0, 13.0)  # file molda.json: the radio's middle
    radio_mounts: tuple = ((-13.0, -9.0), (13.0, -9.0), (13.0, 9.0))  # file radio/outline.json
    lights_at: tuple = (103.0, 0.0)  # file molda.json: the light bar's middle
    lights_mounts: tuple = ((-5.0, -14.0), (-5.0, 14.0))  # file lights/outline.json
    mast_x: float = 70.0  # assumed: beside the radio, on the front bulkhead
    mast_y: float = 14.0  # assumed
    mast: float = 2.0  # datasheet: a 4 mm antenna tube, as RC cars use
    mast_height: float = 112.0  # assumed: a tube 110 mm long, sticking out of the shell
    battery: tuple = (-30.0, 34.0, 13.0, 43.0, 15.0)  # datasheet: a 2S 1000 mAh LiPo, 64 x 30 x 15; x from, x to, y from, y to, height
    motor: float = 12.2  # datasheet: a 370 motor's can, 24.4 mm
    motor_length: float = 30.0  # datasheet: a 370 motor's can
    servo: tuple = (40.5, 63.5, -30.0, -7.0, 12.0)  # datasheet: a micro servo on its side, 23 x 23 x 12, its tabs along y
    shock: float = 4.0  # datasheet: a mini oil shock's body
    shock_rod: float = 1.5  # datasheet


def flat(points, low, high):
    """A solid from an outline in x and y, from `low` to `high` over the road."""
    return Pos(0, 0, low) * extrude(make_face(Polyline(*points, close=True)), amount=high - low)


def make_plate(p):
    top = p.under + p.plate
    outline = [(x, -h) for x, h in p.outline] + [(x, h) for x, h in reversed(p.outline)]
    plate = flat(outline, p.under, top)
    plate = fillet(plate.edges().filter_by(Axis.Z), 3)
    x0, x1, half, high = p.bulkhead
    plate += fillet(Pos((x0 + x1) / 2, 0, (top + high) / 2) * Box(x1 - x0, 2 * half, high - top), 2) if False else Pos((x0 + x1) / 2, 0, (top + high) / 2) * Box(x1 - x0, 2 * half, high - top)
    x0, x1, half, high = p.gearbox
    case = Pos((x0 + x1) / 2, 0, (top + high) / 2) * Box(x1 - x0, 2 * half, high - top)
    plate += fillet(case.edges().filter_by(Axis.X).group_by(Axis.Z)[-1], 6)
    for x0, x1, half, high in (p.bumper_front, p.bumper_rear):
        bumper = Pos((x0 + x1) / 2, 0, (p.under + high) / 2) * Box(x1 - x0, 2 * half, high - p.under)
        plate += fillet(bumper.edges().filter_by(Axis.Z), 5)
    for x, base in ((p.front_tower_x, p.bulkhead[3]), (p.rear_tower_x, p.gearbox[3] - 14)):
        shape = [(-14.0, base - 1), (14.0, base - 1), (p.tower_half, p.tower_top), (-p.tower_half, p.tower_top)]
        tower = Plane.YZ.offset(x - p.tower / 2) * extrude(make_face(Polyline(*shape, close=True)), amount=p.tower)
        tower -= Plane.YZ.offset(x - p.tower) * Pos(0, (base + p.tower_top) / 2 + 4) * extrude(make_face(Polyline((-9.0, -8.0), (9.0, -8.0), (16.0, 8.0), (-16.0, 8.0), close=True)), amount=2 * p.tower)
        plate += tower
    # Posts for the boards, each with a hole for an M2 screw: the controller's and the radio's on the plate, the
    # light bar's on the front bumper.
    for (cx, cy), mounts, base, high in (
        (p.controller_at, p.controller_mounts, top, p.post),
        (p.radio_at, p.radio_mounts, top, p.post),
        (p.lights_at, p.lights_mounts, p.bumper_front[3], p.lights_post),
    ):
        for mx, my in mounts:
            at = Pos(cx + mx, cy + my, base + high / 2)
            plate += at * Cylinder(3.0, high)
            plate -= at * Cylinder(0.9, high + 0.1)
    # The antenna's holder, a boss on the front bulkhead that the tube stands in.
    holder = Pos(p.mast_x, p.mast_y, (top + p.bulkhead[3] + 6) / 2) * Cylinder(p.mast + 2.2, p.bulkhead[3] + 6 - top)
    plate += holder
    plate -= Pos(p.mast_x, p.mast_y, p.bulkhead[3] + 6 - 9) * Cylinder(p.mast + 0.1, 18)
    return plate


def make_arm(p, x, side):
    """An A-arm and its hub carrier, for the axle at x, on the left (side 1) or the right (-1)."""
    inner = (p.bulkhead[2] if x > 0 else p.gearbox[2]) + p.gap
    outer = p.wheel_inside - p.gap - p.carrier
    s = p.arm_spread
    shape = [(x - s - 3, inner), (x + s + 3, inner), (x + 4, outer), (x - 4, outer)]
    arm = flat([(px, side * py) for px, py in shape], p.arm_z, p.arm_z + p.arm)
    window = [(x - s + 3, inner + 3), (x + s - 3, inner + 3), (x + 1, outer - 7), (x - 1, outer - 7)]
    arm -= flat([(px, side * py) for px, py in window], p.arm_z - 1, p.arm_z + p.arm + 1)
    for hinge in (x - s, x + s):
        arm += Pos(hinge, side * inner + side * 2.5, p.arm_z + p.arm / 2) * Rot(0, 90, 0) * Cylinder(p.arm / 2 + 0.6, 6)
    mid = outer + p.carrier / 2
    carrier = Pos(x, side * mid, p.axle_z) * Box(12, p.carrier, 2 * (p.axle_z - p.arm_z))
    carrier = fillet(carrier.edges().filter_by(Axis.Y), 3)
    arm += carrier
    # The hinges' tubes are cut flat with the arm's underside, so that it prints flat on the bed.
    arm -= Pos(x, 0, p.arm_z - 50) * Box(100, 400, 100)
    stub = Pos(x, side * (outer + p.carrier + 9), p.axle_z) * Rot(90, 0, 0) * Cylinder(p.axle, 18)
    return arm + stub


def between(a, b, radius):
    """A rod of `radius` from point a to point b."""
    a, b = Vector(*a), Vector(*b)
    long = (b - a).length
    rod = Cylinder(radius, long)
    way = (b - a).normalized()
    turn = Vector(0, 0, 1).cross(way)
    angle = math.degrees(math.acos(max(-1.0, min(1.0, way.Z))))
    placed = rod.rotate(Axis((0, 0, 0), tuple(turn)), angle) if turn.length > 1e-9 else rod
    middle = (a + b) * 0.5
    return Pos(middle.X, middle.Y, middle.Z) * placed


def make_shock(p, top, bottom):
    """A mini oil shock: its body from the top mount, its rod to the bottom one."""
    t, b = Vector(*top), Vector(*bottom)
    way = (b - t).normalized()
    body_end = t + way * ((b - t).length * 0.6)
    shock = between(tuple(t), tuple(body_end), p.shock) + between(tuple(body_end), tuple(b), p.shock_rod)
    spring = between(tuple(t + way * 3), tuple(body_end - way * 2), p.shock + 1.0) - between(tuple(t), tuple(b), p.shock + 0.3)
    return shock + spring if spring.volume > 0 else shock


def assembly(p):
    parts = {"plate": make_plate(p)}
    for name, x in (("front", p.front_axle), ("rear", p.rear_axle)):
        for side_name, side in (("left", 1), ("right", -1)):
            parts[f"arm_{name}_{side_name}"] = make_arm(p, x, side)
    return parts


def groups(p):
    return {"arms": [f"arm_{a}_{b}" for a in ("front", "rear") for b in ("left", "right")]}


def references(p):
    top = p.under + p.plate
    x0, x1, y0, y1, high = p.battery
    battery = Pos((x0 + x1) / 2, (y0 + y1) / 2, top + high / 2) * Box(x1 - x0, y1 - y0, high)
    battery = fillet(battery.edges(), 2.0)
    motor = Pos(p.gearbox[1] + p.motor_length / 2, 0, top + p.motor + 1) * Rot(0, 90, 0) * Cylinder(p.motor, p.motor_length)
    motor += Pos(p.gearbox[1] + p.motor_length + 1.5, 0, top + p.motor + 1) * Rot(0, 90, 0) * Cylinder(p.motor * 0.6, 3)
    x0, x1, y0, y1, high = p.servo
    servo = Pos((x0 + x1) / 2, (y0 + y1) / 2, top + high / 2) * Box(x1 - x0, y1 - y0, high)
    servo += Pos((x0 + x1) / 2, (y0 + y1) / 2, top + high / 2) * Box(x1 - x0, y1 - y0 + 9, 2)
    servo += Pos((x0 + x1) / 2, y1 - 6, top + high + 2) * Cylinder(2.5, 4)
    servo += Pos((x0 + x1) / 2, y1 - 6, top + high + 4.6) * Box(18, 4, 1.6)
    mast = Pos(p.mast_x, p.mast_y, p.bulkhead[3] + 6 - 18 + p.mast_height / 2) * Cylinder(p.mast, p.mast_height)
    mast += Pos(p.mast_x, p.mast_y, p.bulkhead[3] + 6 - 18 + p.mast_height) * Cylinder(p.mast + 0.8, 3)
    refs = {"battery": battery, "motor": motor, "servo": servo, "mast": mast}
    for name, x, tower in (("front", p.front_axle, p.front_tower_x), ("rear", p.rear_axle, p.rear_tower_x)):
        for side_name, side in (("left", 1), ("right", -1)):
            top_at = (tower, side * (p.tower_half - 6), p.tower_top - 4)
            bottom_at = (x, side * (p.wheel_inside - p.gap - p.carrier - 6), p.arm_z + p.arm + 2)
            refs[f"shock_{name}_{side_name}"] = make_shock(p, top_at, bottom_at)
    return refs


def tags(p, parts):
    plate = parts["plate"]
    top = p.under + p.plate
    bore = [f for f in plate.faces().filter_by(GeomType.CYLINDER) if abs(f.radius - (p.mast + 0.1)) < 0.01]
    deck = [f for f in plate.faces().filter_by(GeomType.PLANE) if f.normal_at().Z > 0.99 and abs(f.center().Z - top) < 1e-3]
    bumper = [f for f in plate.faces().filter_by(GeomType.PLANE) if f.normal_at().Z > 0.99 and abs(f.center().Z - p.bumper_front[3]) < 1e-3 and f.center().X > p.bumper_front[0]]
    return {"plate": {"mast": bore, "deck": max(deck, key=lambda f: f.area), "bumper": max(bumper, key=lambda f: f.area)}}
