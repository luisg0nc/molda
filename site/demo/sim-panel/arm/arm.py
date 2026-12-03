"""The clamp arm: a plate under the box, a reach, an upright and a jaw that grips the edge of a desk."""

from dataclasses import dataclass

from build123d import Axis, Box, Pos, fillet


@dataclass(frozen=True)
class Params:
    width: float = 30.0  # assumed: wide enough not to twist
    plate: float = 72.0  # assumed: most of the box's floor
    thick: float = 14.0  # the study: thinner than this and the root of the reach is stressed past the margin
    reach: float = 100.0  # assumed: how far the box stands out from the upright
    upright: float = 14.0  # assumed
    drop: float = 56.0  # assumed: how far the jaw sits under the box
    desk: float = 28.0  # assumed: the desk's top, as the jaw opens
    jaw: float = 48.0  # assumed: how far the jaw reaches over the desk


def block(x0, x1, z0, z1, width):
    return Pos((x0 + x1) / 2, 0, (z0 + z1) / 2) * Box(x1 - x0, width, z1 - z0)


def make_arm(p):
    back = -p.reach
    top = -p.drop
    bottom = top - p.desk
    arm = block(-p.plate / 2, p.plate / 2, -p.thick, 0, p.width)
    arm += block(back, -p.plate / 2 + 1, -p.thick - 5, -5, p.width)
    arm += block(-p.plate / 2 - 8, -p.plate / 2 + 8, -p.thick - 5, 0, p.width)
    arm += block(back - p.upright, back, bottom - 9, -5, p.width)
    arm += block(back - 1, back + p.jaw, top, top + 9, p.width)
    arm += block(back - 1, back + p.jaw, bottom - 9, bottom, p.width)
    return fillet(arm.edges().filter_by(Axis.Y), 1.5)


def assembly(p):
    return {"arm": make_arm(p)}


def printables(p):
    return {"arm": make_arm(p).rotate(Axis.X, 90)}
