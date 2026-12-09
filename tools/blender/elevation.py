"""
正投影前视图 / 俯视图：用来核对构件高度和平面位置
（55° 斜视图里高度和进深是混在一起的，看不出谁高谁低）
    blender -b --python tools/blender/elevation.py -- front|top out.png
"""
import bpy, math, os, sys
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
mode = argv[0] if argv else 'front'
name = argv[1] if len(argv) > 1 else ('elevation.png' if mode == 'front' else 'plan.png')
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'tmp', name)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'public', 'models', 'kitchen.glb'))

cd = bpy.data.cameras.new('c')
cd.type = 'ORTHO'
cd.clip_start = 1.0
cd.clip_end = 8000.0
cam = bpy.data.objects.new('c', cd)
bpy.context.collection.objects.link(cam)
bpy.context.scene.camera = cam

center = Vector((91.0, 300.0, 130.0))
if mode == 'front':
    # 沿 +Y 看：x 向右，z 向上
    cd.ortho_scale = 560.0
    cam.matrix_world = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    cam.matrix_world.translation = center + Vector((0, -1600, 0))
else:
    # 俯视：x 向右，y 向上（平面图）
    cd.ortho_scale = 560.0
    cam.matrix_world = Matrix(((1, 0, 0, 0), (0, 1, 0, 0), (0, 0, -1, 0), (0, 0, 0, 1)))
    cam.matrix_world.translation = center + Vector((0, 0, 1600))

sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'STUDIO'
sc.display.shading.color_type = 'MATERIAL'
sc.display.shading.show_cavity = True
sc.render.resolution_x = 1000
sc.render.resolution_y = 760
sc.render.filepath = OUT
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.render.render(write_still=True)
print('OUT', OUT)
