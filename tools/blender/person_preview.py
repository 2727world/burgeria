"""
角色参考图：按游戏相机（55° 正交）或正面投影渲一张，用来抠形体
===============================================================
运行：
    blender.exe -b --factory-startup --python tools/blender/person_preview.py -- chef 140 game
    blender.exe -b --factory-startup --python tools/blender/person_preview.py -- customer 120 front

参数：<chef|customer> <ortho_scale> <game|front|side>
输出：tmp/people-<name>-<mode>.png
"""

import bpy
import math
import os
import sys
from mathutils import Matrix, Vector

SIN = math.sin(math.radians(55))
COS = math.cos(math.radians(55))

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'models'))
OUT_DIR = os.path.normpath(os.path.join(HERE, '..', '..', 'tmp'))

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
NAME = ARGS[0] if ARGS else 'chef'
SCALE = float(ARGS[1]) if len(ARGS) > 1 else 130.0
MODE = ARGS[2] if len(ARGS) > 2 else 'game'

CENTER_Z = float(ARGS[3]) if len(ARGS) > 3 else (52.0 if NAME == 'chef' else 40.0)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, NAME + '.glb'))

    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = SCALE
    cam_data.clip_start = 1.0
    cam_data.clip_end = 8000.0
    cam = bpy.data.objects.new('cam', cam_data)
    bpy.context.scene.collection.objects.link(cam)

    if MODE == 'game':
        right = Vector((1.0, 0.0, 0.0))
        up = Vector((0.0, SIN, COS))
        fwd = Vector((0.0, COS, -SIN))
    elif MODE == 'front':
        right = Vector((1.0, 0.0, 0.0))
        up = Vector((0.0, 0.0, 1.0))
        fwd = Vector((0.0, 1.0, 0.0))
    else:  # side
        right = Vector((0.0, -1.0, 0.0))
        up = Vector((0.0, 0.0, 1.0))
        fwd = Vector((-1.0, 0.0, 0.0))

    cam.matrix_world = Matrix((
        (right.x, up.x, -fwd.x, 0.0),
        (right.y, up.y, -fwd.y, 0.0),
        (right.z, up.z, -fwd.z, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    ))
    center = Vector((0.0, 0.0, CENTER_Z))
    cam.matrix_world.translation = center - fwd * 2000.0
    bpy.context.scene.camera = cam

    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'MATERIAL'
    sc.display.shading.show_shadows = True
    sc.display.shading.show_cavity = True
    sc.display.shading.cavity_type = 'BOTH'
    sc.display.shading.show_object_outline = False
    sc.render.resolution_x = 760
    sc.render.resolution_y = 1000
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    if sc.world is None:
        sc.world = bpy.data.worlds.new('preview-world')
    sc.world.color = (0.16, 0.15, 0.14)
    sc.render.image_settings.file_format = 'PNG'
    out = os.path.join(OUT_DIR, 'people-%s-%s.png' % (NAME, MODE))
    sc.render.filepath = out

    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.render.render(write_still=True)
    print('PREVIEW', out)


main()
