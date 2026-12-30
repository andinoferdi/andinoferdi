"""Builds the sea of lanterns in Blender 5.3 from a storyboard (story.js) and films it with Cycles.

blender -b --factory-startup -P sea.py -- <storyboard.json> <night|evening> <wide|tall> <folder> [frames, such as 0,40,90 or all] [percent]
Whole frames already in the folder are kept, so a stopped render carries on where it was.
"""
import json
import math
import os
import sys
import time
import zlib
from pathlib import Path

import bmesh
import bpy
import numpy as np
from bpy_extras import anim_utils
from mathutils import Matrix, Vector, noise

FPS = 24
PICTURES = Path(__file__).resolve().parent / "sky"
SIZES = {"wide": (1664, 700), "tall": (900, 820)}
DEEP = math.radians(-1.5)  # how far under the horizon the sky pictures reach

# Linear light. `sky` holds the opening and the end: picture, zenith, horizon, and the glow round the moon or sun.
THEMES = {
    "night": {
        "sky": [
            dict(picture="moon", zenith=(0.0011, 0.0032, 0.0068), horizon=(0.0085, 0.0215, 0.031), glow=(0.62, 0.84, 1.0), near=0.085, wide=0.018, strength=1.0),
            dict(picture="stars", turn=0.5, zenith=(0.0009, 0.0026, 0.0058), horizon=(0.0070, 0.0180, 0.027), glow=(0.62, 0.84, 1.0), near=0.075, wide=0.015, strength=1.25),
        ],
        "height": (13.2, 13.2), "disc": (5.0, 5.0), "disc_colour": (1, 1, 1), "radius": 0.95, "lamp": (1.5, 1.2), "lamp_colour": (0.70, 0.85, 1.0),
        "land": [((0.0075, 0.0185, 0.0265), (0.0014, 0.0042, 0.0072))] * 2,
        "fill": (0.075, 0.060), "fill_colour": (0.42, 0.68, 1.0), "deep": (0.0012, 0.0062, 0.0095),
    },
    "evening": {
        "sky": [
            dict(picture="glow", zenith=(0.040, 0.062, 0.125), horizon=(0.46, 0.165, 0.060), glow=(1.0, 0.46, 0.15), near=0.75, wide=0.22, strength=1.0),
            dict(picture="dusk", zenith=(0.0030, 0.0060, 0.0170), horizon=(0.060, 0.026, 0.040), glow=(1.0, 0.36, 0.17), near=0.055, wide=0.045, strength=1.0),
        ],
        "height": (3.4, -2.2), "disc": (26.0, 9.0), "disc_colour": (1.0, 0.50, 0.17), "radius": 1.15, "lamp": (2.2, 0.0), "lamp_colour": (1.0, 0.55, 0.24),
        "land": [((0.22, 0.082, 0.045), (0.050, 0.030, 0.045)), ((0.028, 0.015, 0.026), (0.0050, 0.0042, 0.0100))],
        "fill": (0.30, 0.060), "fill_colour": (0.62, 0.62, 1.0), "deep": (0.0030, 0.0085, 0.0140),
    },
}


def animate(owner, path, index, values):
    """One linear curve with a key on every frame."""
    data = owner.animation_data_create()
    if data.action is None:
        data.action = bpy.data.actions.new(owner.name)
        data.action_slot = data.action.slots.new(owner.id_type, owner.name)
    curves = anim_utils.action_ensure_channelbag_for_slot(data.action, data.action_slot).fcurves
    curve = curves.new(path, index=index)
    curve.keyframe_points.add(len(values))
    flat = np.empty(len(values) * 2, np.float32)
    flat[0::2] = np.arange(len(values))
    flat[1::2] = values
    curve.keyframe_points.foreach_set("co", flat)
    curve.keyframe_points.foreach_set("interpolation", np.ones(len(values), np.int32))
    curve.update()


class Shader:
    """A few words for building node trees."""

    def __init__(self, tree, output):
        self.tree = tree
        tree.nodes.clear()
        self.out = self.node(output)

    def node(self, kind, inputs=None, **settings):
        made = self.tree.nodes.new(kind)
        for name, value in settings.items():
            setattr(made, name, value)
        for name, value in (inputs or {}).items():
            socket = made.inputs[name]
            if isinstance(value, bpy.types.NodeSocket):
                self.tree.links.new(value, socket)
            else:
                socket.default_value = value
        return made

    def math(self, operation, a, b=0.0, c=0.0):
        return self.node("ShaderNodeMath", {0: a, 1: b, 2: c}, operation=operation).outputs[0]

    def blend(self, factor, a, b):
        return self.node("ShaderNodeMix", {0: factor, 6: a, 7: b}, data_type="RGBA").outputs[2]

    def end(self, socket):
        self.tree.links.new(socket, self.out.inputs[0])


def material(name):
    made = bpy.data.materials.new(name)
    if made.node_tree is None:
        made.use_nodes = True
    return made, Shader(made.node_tree, "ShaderNodeOutputMaterial")


def add_mesh(name, points, faces, look=None, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    if smooth:
        mesh.shade_smooth()
    if look:
        mesh.materials.append(look)
    made = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(made)
    return made


def add_lamp(name, kind, colour, **settings):
    lamp = bpy.data.lights.new(name, kind)
    lamp.color = colour
    for key, value in settings.items():
        setattr(lamp, key, value)
    made = bpy.data.objects.new(name, lamp)
    bpy.context.scene.collection.objects.link(made)
    return made


def between(pair, dusk):
    return pair[0] + (pair[1] - pair[0]) * dusk


def direction(height):
    return Vector((0, math.cos(math.radians(height)), math.sin(math.radians(height))))


# ---------- Sky ----------
def sky_picture(name, look, height, width=4096):
    """A photograph's clouds and stars over a painted gradient, with the glow of the moon or the sun."""
    source = bpy.data.images.load(str(PICTURES / f"{look['picture']}.webp"))
    source.colorspace_settings.name = "Non-Color"
    w, h = source.size
    code = np.empty(w * h * 4, np.float32)
    source.pixels.foreach_get(code)
    code = code.reshape(h, w, 4)[:, :, 0] ** 2
    detail = np.minimum(code / np.maximum(1 - code, 1e-3), 30)
    up = (np.arange(width // 2) + 0.5) / (width // 2) * math.pi - math.pi / 2
    rows = np.clip((up - DEEP) / (math.pi / 2 - DEEP) * h, 0, h - 1).astype(int)
    detail = detail[rows][:, (np.arange(width) * w // width + int(look.get("turn", 0) * w)) % w]
    detail[up < DEEP] = 1
    rise = (1 - np.exp(-np.maximum(up, 0) * 4.4))[:, None, None]
    picture = (np.array(look["horizon"]) * (1 - rise) + np.array(look["zenith"]) * rise) * detail[:, :, None]
    across = ((np.arange(width) + 0.5) / width - 0.5) * 2 * math.pi
    tilt = math.radians(height)
    angle = np.arccos(np.clip(np.sin(up)[:, None] * math.sin(tilt) + np.cos(up)[:, None] * math.cos(tilt) * np.cos(across)[None], -1, 1))
    halo = np.exp(-angle / 0.045) * look["near"] + np.exp(-angle / 0.24) * look["wide"]
    picture += (halo * (0.65 + 0.35 * np.minimum(detail, 2)))[:, :, None] * np.array(look["glow"])
    picture *= look["strength"]
    pixels = np.ones((width // 2, width, 4), np.float32)
    pixels[:, :, :3] = picture
    made = bpy.data.images.new(name, width, width // 2, float_buffer=True)
    made.pixels.foreach_set(pixels.ravel())
    made.update()
    made.pack()
    bpy.data.images.remove(source)
    return made


def build_sky(theme, dusk):
    world = bpy.data.worlds.new("Sky")
    bpy.context.scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    s = Shader(world.node_tree, "ShaderNodeOutputWorld")
    where = s.node("ShaderNodeMapping", {0: s.node("ShaderNodeTexCoord").outputs["Generated"], "Rotation": (0, 0, -math.pi / 2)}).outputs[0]
    pictures = [s.node("ShaderNodeTexEnvironment", {0: where}, image=sky_picture(f"Sky {i}", look, max(theme["height"][i], 0.0))).outputs[0] for i, look in enumerate(theme["sky"])]
    fade = s.node("ShaderNodeValue", name="Dusk")
    animate(world.node_tree, 'nodes["Dusk"].outputs[0].default_value', 0, dusk)
    s.end(s.node("ShaderNodeBackground", {0: s.blend(fade.outputs[0], *pictures)}).outputs[0])

    # The disc itself, with the moon's real face by night.
    look, s = material("Disc")
    colour = (*theme["disc_colour"], 1)
    if theme["sky"][0]["picture"] == "moon":
        colour = s.node("ShaderNodeTexImage", image=bpy.data.images.load(str(PICTURES / "moon_face.webp"))).outputs[0]
    bright = s.node("ShaderNodeValue", name="Bright")
    animate(look.node_tree, 'nodes["Bright"].outputs[0].default_value', 0, between(theme["disc"], dusk))
    s.end(s.node("ShaderNodeEmission", {0: colour, 1: bright.outputs[0]}).outputs[0])
    far, sides = 5000, 96
    radius = far * math.tan(math.radians(theme["radius"]))
    turn = [i / sides * 2 * math.pi for i in range(sides)]
    disc = add_mesh("Disc", [(radius * math.cos(a), radius * math.sin(a), 0) for a in turn], [range(sides)], look)
    for corner, a in zip(disc.data.uv_layers.new().data, turn):
        corner.uv = (0.5 + 0.49 * math.cos(a), 0.5 + 0.49 * math.sin(a))
    lamp = add_lamp("Moonlight", "SUN", theme["lamp_colour"], angle=math.radians(1.9))
    # The water mirrors the disc itself; its lamp and the sky's soft light from behind the lens only shape the paper.
    fill = add_lamp("Open sky", "SUN", theme["fill_colour"], angle=math.radians(90))
    fill.rotation_euler = (math.radians(52), 0, math.radians(-24))
    animate(fill.data, "energy", 0, between(theme["fill"], dusk))
    lamp.visible_glossy = fill.visible_glossy = False
    heights = between(theme["height"], dusk)
    for axis in (1, 2):
        animate(disc, "location", axis, [direction(h)[axis] * far for h in heights])
    # Seen from the sea, the moon's face stands upright.
    animate(disc, "rotation_euler", 0, [math.radians(90 + h) for h in heights])
    animate(lamp, "rotation_euler", 0, [-math.radians(90 - max(h, 0.5)) for h in heights])
    animate(lamp.data, "energy", 0, between(theme["lamp"], dusk) * np.clip((heights + 1.0) / 2.5, 0, 1))


def build_land(theme, dusk):
    """Two volcanoes and low hills far behind the sea, as over the Java coast."""
    look, s = material("Land")
    height = s.node("ShaderNodeSeparateXYZ", {0: s.node("ShaderNodeNewGeometry").outputs["Position"]}).outputs[2]
    up = s.node("ShaderNodeMapRange", {0: height, 2: 190.0}).outputs[0]
    fade = s.node("ShaderNodeValue", name="Dusk")
    animate(look.node_tree, 'nodes["Dusk"].outputs[0].default_value', 0, dusk)
    ends = [s.blend(up, (*low, 1), (*high, 1)) for low, high in theme["land"]]
    s.end(s.node("ShaderNodeEmission", {0: s.blend(fade.outputs[0], *ends)}).outputs[0])
    points, faces, steps, far = [], [], 1400, 2600
    for i in range(steps + 1):
        a = (i / steps * 2 - 1) * 1.2
        top = 5 + 13 * noise.noise((a * 7, 3, 0)) ** 2 + 9 * abs(a)
        for at, width, peak in ((-0.31, 0.34, 165), (0.43, 0.46, 250), (0.78, 0.30, 120)):
            x = abs(a - at) / width
            if x < 1:
                top = max(top, peak * (1.08 * (1 - x) ** 1.8 - 0.08 * max(0, 1 - x / 0.05)))
        rough = min(1, top / 70)
        top += rough * sum(noise.noise((a * scale, scale, 0)) * size for scale, size in ((14, 13), (45, 6), (140, 2.6), (420, 1.0)))
        points += [(far * math.sin(a), far * math.cos(a), -8), (far * math.sin(a), far * math.cos(a), top)]
        if i:
            faces.append((2 * i - 2, 2 * i, 2 * i + 1, 2 * i - 1))
    add_mesh("Land", points, faces, look)


# ---------- Sea ----------
def build_sea(theme, lead):
    look, s = material("Water")
    where = s.node("ShaderNodeNewGeometry").outputs["Position"]
    normal = None
    # Ripples too small for the mesh. They change with the fourth coordinate, so they live instead of sliding.
    for scale, height, speed, turn in ((1.3, 0.085, 0.55, 0.4), (4.6, 0.038, 1.1, 1.7), (15.0, 0.010, 2.2, 2.9)):
        spot = s.node("ShaderNodeMapping", {0: where, "Rotation": (0, 0, turn), "Scale": (1, 1.7, 1)}).outputs[0]
        ripple = s.node("ShaderNodeTexNoise", {"Vector": spot, "Scale": scale, "Detail": 3.0}, noise_dimensions="4D")
        clock = ripple.inputs["W"].driver_add("default_value").driver
        clock.expression = f"frame * {speed / FPS}"
        bump = s.node("ShaderNodeBump", {"Height": ripple.outputs[0], "Distance": height, "Strength": 0.55})
        if normal:
            s.tree.links.new(normal, bump.inputs["Normal"])
        normal = bump.outputs[0]
    # Far off, a pixel holds many waves: what it cannot show makes the water rougher.
    rough = s.node("ShaderNodeMapRange", {0: s.node("ShaderNodeCameraData").outputs["View Distance"], 1: 15.0, 2: 420.0, 3: 0.05, 4: 0.27}).outputs[0]
    s.end(s.node("ShaderNodeBsdfPrincipled", {"Base Color": (*theme["deep"], 1), "Roughness": rough, "IOR": 1.333, "Normal": normal}).outputs[0])

    sea = add_mesh("Sea", [(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0)], [(0, 1, 2, 3)], look)
    tile, across, along = 64, 6, 6
    waves = sea.modifiers.new("Waves", "OCEAN")
    for key, value in dict(geometry_mode="GENERATE", spatial_size=tile, resolution=16, viewport_resolution=8, repeat_x=across, repeat_y=along, wind_velocity=5.4, wave_scale=0.32,
                           choppiness=0.9, wave_alignment=0.35, wave_direction=math.radians(70), wave_scale_min=0.02, random_seed=3).items():
        setattr(waves, key, value)
    clock = waves.driver_add("time").driver
    clock.expression = f"{40 - lead / FPS} + frame / {FPS}"
    sea.data.shade_smooth()
    sea.cycles.use_motion_blur = False
    sea.location = (-(across - 1) / 2 * tile, 0, 0)
    # Past the simulated water a flat sheet carries the ripples to the horizon.
    x, y0, y1, far = across / 2 * tile - 0.6, -tile / 2 + 0.6, (along - 0.5) * tile - 0.6, 9000
    add_mesh("Far sea", [(-far, -far, 0), (far, -far, 0), (far, far, 0), (-far, far, 0), (-x, y0, 0), (x, y0, 0), (x, y1, 0), (-x, y1, 0)], [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], look)


# ---------- Lanterns ----------
FLAME = 0.10  # the flame's height over the mouth, in lantern heights


def lantern_materials():
    """Paper lit from inside by one flame at the mouth. The object's colour carries how bright it burns (red channel)."""
    look, s = material("Lantern paper")
    spot = s.node("ShaderNodeTexCoord").outputs["Object"]
    info = s.node("ShaderNodeObjectInfo")
    burn = s.node("ShaderNodeSeparateColor", {0: info.outputs["Color"]}).outputs[0]
    away = s.node("ShaderNodeVectorMath", {0: spot, 1: (0, 0, FLAME)}, operation="DISTANCE").outputs["Value"]
    reach = s.math("DIVIDE", 0.105, s.math("ADD", s.math("MULTIPLY", away, away), 0.035))
    own = s.math("MULTIPLY", info.outputs["Random"], 40.0)
    fibre = s.node("ShaderNodeTexNoise", {"Vector": spot, "W": own, "Scale": 5.0, "Detail": 7.0, "Roughness": 0.62}, noise_dimensions="4D").outputs[0]
    cloth = s.node("ShaderNodeMapRange", {0: fibre, 1: 0.3, 2: 0.72, 3: 0.62, 4: 1.28}).outputs[0]
    # Four glued seams, where two sheets overlap and less light comes through.
    parts = s.node("ShaderNodeSeparateXYZ", {0: spot}).outputs
    turn = s.math("ARCTAN2", parts[1], parts[0])
    seam = s.math("SUBTRACT", 1.0, s.math("MULTIPLY", s.math("POWER", s.math("ABSOLUTE", s.math("COSINE", s.math("MULTIPLY", turn, 2.0))), 220.0), 0.38))
    # Paper seen edge-on is thicker.
    edge = s.math("SUBTRACT", 1.0, s.math("MULTIPLY", s.math("POWER", s.node("ShaderNodeLayerWeight", {0: 0.5}).outputs["Facing"], 2.2), 0.55))
    light = s.math("MULTIPLY", s.math("MULTIPLY", reach, cloth), s.math("MULTIPLY", seam, edge))
    ramp = s.node("ShaderNodeValToRGB", {0: light})
    stops = ramp.color_ramp
    for i, (at, colour) in enumerate(((0.0, (0.05, 0.005, 0.0002, 1)), (0.17, (0.26, 0.052, 0.0020, 1)), (0.50, (0.66, 0.185, 0.008, 1)), (1.0, (1.0, 0.52, 0.085, 1)))):
        stop = stops.elements[0] if i == 0 else stops.elements[1] if i == 1 else stops.elements.new(at)
        stop.position, stop.color = at, colour
    tint = s.blend(s.math("MULTIPLY", info.outputs["Random"], 0.32), ramp.outputs[0], (0.70, 0.110, 0.004, 1))
    shine = s.node("ShaderNodeEmission", {0: tint, 1: s.math("MULTIPLY", burn, 0.85)}).outputs[0]
    crease = s.node("ShaderNodeBump", {"Height": fibre, "Distance": 0.03, "Strength": 0.5}).outputs[0]
    sheet = s.node("ShaderNodeMixShader", {0: 0.45, 1: s.node("ShaderNodeBsdfDiffuse", {0: (0.62, 0.55, 0.44, 1), "Normal": crease}).outputs[0], 2: s.node("ShaderNodeBsdfTranslucent", {0: (0.62, 0.50, 0.36, 1)}).outputs[0]})
    s.end(s.node("ShaderNodeAddShader", {0: shine, 1: sheet.outputs[0]}).outputs[0])

    fire, s = material("Flame")
    burn = s.node("ShaderNodeSeparateColor", {0: s.node("ShaderNodeObjectInfo").outputs["Color"]}).outputs[0]
    s.end(s.node("ShaderNodeEmission", {0: (1.0, 0.60, 0.20, 1), 1: s.math("MULTIPLY", burn, 34.0)}).outputs[0])

    hoop, s = material("Hoop")
    s.end(s.node("ShaderNodeBsdfDiffuse", {0: (0.10, 0.060, 0.030, 1)}).outputs[0])
    return look, fire, hoop


def lantern_mesh(kind, looks):
    """A sky lantern one unit high: a tall paper bag, softly dented, on a bamboo hoop, with its flame inside."""
    profile = [(0.0, 0.265), (0.05, 0.282), (0.16, 0.315), (0.32, 0.352), (0.5, 0.378), (0.66, 0.386), (0.79, 0.372), (0.88, 0.335), (0.945, 0.262), (0.982, 0.150), (1.0, 0.0)]
    sides, points, faces, looks_at = 48, [], [], []
    for z, radius in profile:
        for k in range(sides):
            a = k / sides * 2 * math.pi
            dent = 1 + 0.030 * math.cos(4 * a) + 0.050 * noise.noise((math.cos(a) * 1.6, math.sin(a) * 1.6, z * 2.2 + kind * 9)) * min(1, z * 4)
            points.append((radius * dent * math.cos(a), radius * dent * math.sin(a), z + 0.02 * noise.noise((a, z * 3, kind * 5)) * min(1, z * 4)))
    for i in range(len(profile) - 1):
        for k in range(sides):
            faces.append((i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k))
            looks_at.append(0)

    def shell(rings, around, look):
        base = len(points)
        for ring in rings:
            points.extend(ring)
        for i in range(len(rings) - 1):
            for k in range(around):
                faces.append((base + i * around + k, base + i * around + (k + 1) % around, base + (i + 1) * around + (k + 1) % around, base + (i + 1) * around + k))
                looks_at.append(look)

    shell([[(0.045 * math.sin(p) * math.cos(a), 0.045 * math.sin(p) * math.sin(a), FLAME - 0.055 + 0.085 * (1 - math.cos(p)) * (1 + 0.5 * (p > 2)))
            for a in (k / 12 * 2 * math.pi for k in range(12))] for p in (i / 8 * math.pi for i in range(9))], 12, 1)
    shell([[((0.268 + 0.011 * math.cos(p)) * math.cos(a), (0.268 + 0.011 * math.cos(p)) * math.sin(a), 0.011 * math.sin(p)) for a in (k / 48 * 2 * math.pi for k in range(48))]
           for p in (i / 6 * 2 * math.pi for i in range(7))], 48, 2)
    mesh = bpy.data.meshes.new(f"Lantern {kind}")
    mesh.from_pydata(points, [], faces)
    for look in looks:
        mesh.materials.append(look)
    mesh.polygons.foreach_set("material_index", looks_at)
    mesh.shade_smooth()
    return mesh


def build_lanterns(story):
    looks = lantern_materials()
    meshes = [lantern_mesh(kind, looks) for kind in range(5)]
    group = bpy.data.collections.new("Lanterns")
    bpy.context.scene.collection.children.link(group)
    for i, lantern in enumerate(story["lanterns"]):
        made = bpy.data.objects.new(f"Day {i + 1}", meshes[i % len(meshes)])
        group.objects.link(made)
        made.scale = (lantern["size"],) * 3
        made.rotation_euler.z = lantern["seed"] * 6.283
        path = np.array(lantern["path"], np.float32)
        for axis in range(3):
            animate(made, "location", axis, path[:, axis])
        animate(made, "rotation_euler", 0, path[:, 3])
        animate(made, "rotation_euler", 1, path[:, 4])
        animate(made, "color", 0, path[:, 5])
        animate(made, "scale", 2, path[:, 6] * lantern["size"])
    return meshes


# ---------- Paper boat ----------
def build_boat(story, lantern):
    bow, stern = (0, 1.1, 0.64), (0, -1.1, 0.64)
    apex, front, back = (0.018, -0.02, 1.44), (0, 0.62, 0.46), (0, -0.64, 0.46)
    triangles = [(apex, front, (-0.09, 0, 0.44)), (apex, (-0.09, 0, 0.44), back), (apex, (0.09, 0, 0.44), front), (apex, back, (0.09, 0, 0.44))]
    for side in (-1, 1):
        rim, crease = (side * 0.44, 0, 0.48), (side * 0.34, 0, 0.2)
        ahead, behind, foot = (side * 0.14, 0.52, 0), (side * 0.14, -0.52, 0), (side * 0.09, 0, 0.44)
        triangles += [(bow, crease, rim), (rim, crease, stern), (bow, ahead, crease), (crease, ahead, behind), (crease, behind, stern), (front, ahead, foot), (foot, ahead, behind), (foot, behind, back)]
        # The brim: the sheet's edge folded back down the outside of the wall, a little off it.
        for end in (bow, stern):
            half = [(r + (c - r) * 0.52) for r, c in zip(rim, crease)]
            free = (half[0] + side * 0.028, half[1], half[2])
            triangles.append(((rim[0] + side * 0.004, 0, rim[2]), free, end))
    triangles += [(bow, (0.14, 0.52, 0), (-0.14, 0.52, 0)), (stern, (-0.14, -0.52, 0), (0.14, -0.52, 0)), ((-0.14, 0.52, 0), (0.14, 0.52, 0), (0.14, -0.52, 0)), ((-0.14, 0.52, 0), (0.14, -0.52, 0), (-0.14, -0.52, 0))]

    look, s = material("Boat paper")
    spot = s.node("ShaderNodeTexCoord").outputs["Object"]
    fibre = s.node("ShaderNodeTexNoise", {"Vector": spot, "Scale": 9.0, "Detail": 9.0, "Roughness": 0.65}).outputs[0]
    crease = s.node("ShaderNodeBump", {"Height": fibre, "Distance": 0.03, "Strength": 0.6}).outputs[0]
    page = s.blend(s.node("ShaderNodeMapRange", {0: fibre, 1: 0.3, 2: 0.7}).outputs[0], (0.72, 0.68, 0.60, 1), (0.90, 0.88, 0.82, 1))
    s.end(s.node("ShaderNodeMixShader", {0: 0.48, 1: s.node("ShaderNodeBsdfDiffuse", {0: page, "Normal": crease}).outputs[0], 2: s.node("ShaderNodeBsdfTranslucent", {0: page}).outputs[0]}).outputs[0])

    boat = add_mesh("Paper boat", [point for triangle in triangles for point in triangle], [(i, i + 1, i + 2) for i in range(0, len(triangles) * 3, 3)], look)
    # Each facet is cut finer and pressed a little out of flat, as handled paper is; its rim stays on the fold.
    sheet = bmesh.new()
    sheet.from_mesh(boat.data)
    rims = {v for v in sheet.verts}
    bmesh.ops.subdivide_edges(sheet, edges=sheet.edges, cuts=7, use_grid_fill=True)
    sheet.normal_update()
    for vertex in sheet.verts:
        if vertex not in rims and not vertex.is_boundary:
            vertex.co += vertex.normal * (0.020 * noise.noise(vertex.co * 3.1) + 0.006 * noise.noise(vertex.co * 11))
    sheet.to_mesh(boat.data)
    sheet.free()
    boat.data.shade_smooth()
    boat.scale = (1.3,) * 3
    path = np.array(story["boat"], np.float32)
    for axis in range(3):
        animate(boat, "location", axis, path[:, axis])
    for axis, column in ((1, 3), (0, 4), (2, 5)):
        animate(boat, "rotation_euler", axis, path[:, column])

    # Its own lamp hangs from a skewer over the bow.
    wood, s = material("Skewer")
    s.end(s.node("ShaderNodeBsdfDiffuse", {0: (0.23, 0.13, 0.06, 1)}).outputs[0])
    foot, tip = Vector((0, 0.86, 0.50)), Vector((0, 1.26, 1.20))
    ring = [((tip - foot).to_track_quat("Z", "Y").to_matrix() @ Vector((0.012 * math.cos(a), 0.012 * math.sin(a), 0))) for a in (k / 8 * 2 * math.pi for k in range(8))]
    skewer = add_mesh("Skewer", [foot + p for p in ring] + [tip + p for p in ring], [(k, (k + 1) % 8, 8 + (k + 1) % 8, 8 + k) for k in range(8)], wood)
    lamp = bpy.data.objects.new("Boat lamp", lantern)
    bpy.context.scene.collection.objects.link(lamp)
    lamp.scale, lamp.location = (0.23,) * 3, tip + Vector((0, 0.01, -0.27))
    times = np.array(story["times"])
    animate(lamp, "color", 0, 1.5 + 0.12 * np.sin(times * 7.1) * np.sin(times * 11.3))
    glow = add_lamp("Boat lamp light", "POINT", (1.0, 0.47, 0.15), energy=5.5, shadow_soft_size=0.07)
    glow.location = lamp.location + Vector((0, -0.02, -0.04))
    # A candle stands in each half of the hull, so the paper itself glows.
    candles = []
    for end in (-1, 1):
        candle = add_lamp("Candle", "POINT", (1.0, 0.50, 0.18), shadow_soft_size=0.05)
        candle.location = (0, end * 0.36, 0.33)
        animate(candle.data, "energy", 0, 2.6 + 0.35 * np.sin(times * 6.3 + end) * np.sin(times * 9.7))
        candles.append(candle)
    for part in (skewer, lamp, glow, *candles):
        part.parent = boat


# ---------- Lens ----------
def build_camera(story, shape):
    scene = bpy.context.scene
    lens = bpy.data.cameras.new("Lens")
    camera = bpy.data.objects.new("Camera", lens)
    scene.collection.objects.link(camera)
    scene.camera = camera
    path = np.array(story["camera"], np.float32)
    for axis in range(3):
        animate(camera, "location", axis, path[:, axis])
    animate(camera, "rotation_euler", 0, np.radians(90 + path[:, 3]))
    lens.lens, lens.clip_end = float(path[0, 4]), 20000
    lens.dof.use_dof = True
    lens.dof.aperture_fstop = 0.9
    animate(lens, "dof.focus_distance", 0, np.array(story["boat"], np.float32)[:, 1] - path[:, 1])
    scene.render.resolution_x, scene.render.resolution_y = SIZES[shape]


def build_finish():
    """Bloom, then AgX. The words and rounded corners are laid on later, every night."""
    scene = bpy.context.scene
    tree = bpy.data.node_groups.new("Finish", "CompositorNodeTree")
    scene.compositing_node_group = tree
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    layers, out = tree.nodes.new("CompositorNodeRLayers"), tree.nodes.new("NodeGroupOutput")
    last = layers.outputs["Image"]
    for size, strength in ((0.35, 0.10), (0.85, 0.085)):
        glare = tree.nodes.new("CompositorNodeGlare")
        glare.inputs["Type"].default_value = "Bloom"
        glare.inputs["Quality"].default_value = "High"
        glare.inputs["Threshold"].default_value = 0.25
        glare.inputs["Smoothness"].default_value = 0.6
        glare.inputs["Strength"].default_value = strength
        glare.inputs["Size"].default_value = size
        tree.links.new(last, glare.inputs["Image"])
        last = glare.outputs["Image"]
    tree.links.new(last, out.inputs[0])
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = 1.0


def settings(percent, samples=128):
    scene = bpy.context.scene
    render, cycles = scene.render, scene.cycles
    render.engine = "CYCLES"
    render.resolution_percentage = percent
    render.fps = FPS
    render.use_persistent_data = True
    render.compositor_device = "GPU"
    render.image_settings.file_format = "PNG"
    render.image_settings.color_mode = "RGB"
    render.image_settings.color_depth = "16"
    render.image_settings.compression = 15
    for key, value in dict(samples=samples, use_adaptive_sampling=True, adaptive_threshold=0.03, use_denoising=True, denoiser="OPENIMAGEDENOISE", denoising_use_gpu=True, use_animated_seed=True, use_light_tree=True,
                           max_bounces=5, diffuse_bounces=2, glossy_bounces=4, transmission_bounces=3, sample_clamp_indirect=5, sample_clamp_direct=60, caustics_reflective=False, caustics_refractive=False).items():
        setattr(cycles, key, value)
    devices = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            devices.compute_device_type = kind
        except TypeError:
            continue
        devices.refresh_devices()
        found = [device for device in devices.devices if device.type == kind]
        for device in devices.devices:
            device.use = device.type == kind
        if found:
            cycles.device = "GPU"
            return kind
    cycles.device = "CPU"
    return "CPU"


def build(story, theme_name, shape):
    theme, dusk = THEMES[theme_name], np.array(story["dusk"])
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 0, len(story["times"]) - 1
    build_sky(theme, dusk)
    build_land(theme, dusk)
    build_sea(theme, story["lead"])
    build_boat(story, build_lanterns(story)[0])
    build_camera(story, shape)
    build_finish()


def whole(path):
    """Whether a PNG is complete. A power cut can leave a file of the right size that is full of zeros."""
    data = path.read_bytes() if path.exists() else b""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        return False
    at = 8
    while at + 12 <= len(data):
        size = int.from_bytes(data[at:at + 4], "big")
        kind = data[at + 4:at + 8]
        if zlib.crc32(data[at + 4:at + 8 + size]) != int.from_bytes(data[at + 8 + size:at + 12 + size], "big"):
            return False
        if kind == b"IEND":
            return True
        at += 12 + size
    return False


def main(arguments):
    storyboard, theme, shape, folder = arguments[:4]
    chosen = arguments[4] if len(arguments) > 4 else "all"
    percent = int(arguments[5]) if len(arguments) > 5 else 100
    bpy.ops.wm.read_factory_settings(use_empty=True)
    story = json.loads(Path(storyboard).read_text())
    began = time.time()
    build(story, theme, shape)
    print("built in", round(time.time() - began, 1), "s, drawing on", settings(percent), flush=True)
    scene, folder = bpy.context.scene, Path(folder).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    frames = range(len(story["times"])) if chosen == "all" else [int(n) for n in chosen.split(",")]
    for n in frames:
        target = folder / f"{n:04d}.png"
        if whole(target):
            continue
        began = time.time()
        scene.frame_set(n)
        scene.render.filepath = str(folder / "part.png")
        bpy.ops.render.render(write_still=True)
        with open(folder / "part.png", "r+b") as part:
            os.fsync(part.fileno())
        (folder / "part.png").replace(target)  # a stopped render never leaves half a frame
        print(f"frame {n}: {time.time() - began:.1f} s", flush=True)


if __name__ == "__main__" and "--" in sys.argv:
    main(sys.argv[sys.argv.index("--") + 1:])
