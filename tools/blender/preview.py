"""
按游戏的相机参数渲一张参考图，用来判断「模型本身长什么样」
=================================================================
游戏相机（scene3d.js）：
    OrthographicCamera(-640, 640, 380, -380)
    position = (0, BACK*cos55, BACK*sin55)
    rotation.x = -90° + 55°

换算成 Blender（Z 朝上、-Y 朝镜头，game(x,y,z) → blender(x, -z, y)）后，
相机基向量是：
    right   = (1, 0, 0)
    up      = (0, sin55, cos55)
    forward = (0, cos55, -sin55)

这里用 Workbench + MATCAP 渲染，不摆灯 —— 目的是看**形体**，
不是看光照（光照在 three.js 里调）。

运行：
    blender.exe -b --factory-startup --python tools/blender/preview.py
"""

import bpy
import math
import os

SIN = math.sin(math.radians(55))
COS = math.cos(math.radians(55))

HERE = os.path.dirname(os.path.abspath(__file__))
GLB = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'models', 'kitchen.glb'))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'tmp', 'kitchen-preview.png'))


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB)

    cam_data = bpy.data.cameras.new('gamecam')
    cam_data.type = 'ORTHO'
    import sys
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    scale = float(argv[0]) if argv else 1280.0
    global OUT
    if len(argv) > 1:
        OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'tmp', argv[1]))
    cam_data.ortho_scale = scale       # 与 1280 逻辑宽度一致
    cam_data.clip_start = 1.0
    cam_data.clip_end = 6000.0
    cam = bpy.data.objects.new('gamecam', cam_data)
    bpy.context.collection.objects.link(cam)

    from mathutils import Matrix, Vector
    right = Vector((1.0, 0.0, 0.0))
    up = Vector((0.0, SIN, COS))
    fwd = Vector((0.0, COS, -SIN))
    # Blender 相机看自身 -Z，所以第三列取 -forward
    cam.matrix_world = Matrix((
        (right.x, up.x, -fwd.x, 0.0),
        (right.y, up.y, -fwd.y, 0.0),
        (right.z, up.z, -fwd.z, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    ))
    # 画面中心对准后厨中心（game 坐标 x≈91, 高度≈110, 进深 z≈-300）
    center = Vector((91.0, 300.0, 110.0))
    cam.location = center - fwd * 1800.0
    cam.rotation_euler = (0.0, 0.0, 0.0)
    # matrix_world 已被旋转占满，位置单独给
    cam.matrix_world.translation = cam.location

    bpy.context.scene.camera = cam

    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'MATERIAL'
    sc.display.shading.show_shadows = True
    sc.display.shading.show_cavity = True
    sc.display.shading.cavity_type = 'BOTH'
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 760
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = 'PNG'
    sc.render.filepath = OUT

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.render.render(write_still=True)
    print('PREVIEW', OUT)


main()
