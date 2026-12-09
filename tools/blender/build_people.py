"""
用 Blender 建「人」：厨师 + 顾客，导出 chef.glb / customer.glb
=============================================================
和 build_kitchen.py 同一套尺子：尺寸写**屏幕像素**，脚底在 z=0，
脸朝镜头（Blender -Y，导出后 glTF +Z），和 scene3d.js 的 wx/wy/wz 对齐。

人物的特殊之处是**要能动**。所以不是一堆合并的网格，而是：

    LegL / LegR   空物体，枢轴放在髋部 —— JS 里 rotation.x 就是抬腿
    ArmL / ArmR   空物体，枢轴放在肩部 —— JS 里 rotation.x 就是摆臂
    Cap / Tail / Bun  三块发型，JS 按 hairstyle 切显隐
    Shirt / Skin / Hair / Pants / Shoe  五个材质名，JS 直接改 color

也就是说：形体交给 Blender，颜色和动作仍归游戏管。

运行：
    blender.exe -b --factory-startup --python tools/blender/build_people.py
"""

import bpy
import bmesh
import math
import os
from mathutils import Matrix

TAU = math.pi * 2


# ---------------------------------------------------------------- 颜色

def srgb(hexstr):
    """#rrggbb（sRGB）→ Blender 线性色，避免上屏偏亮/偏灰"""
    h = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def material(name, color, rough=0.72, metal=0.0):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    m.diffuse_color = (*color, 1.0)
    return m


# ---------------------------------------------------------------- 基础构造

def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def empty(name, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = 'PLAIN_AXES'
    e.empty_display_size = 2.0
    e.location = loc
    return link(e)


def _mesh(name, verts, faces, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = smooth
    return link(ob)


def ring_pts(z, rx, ry, ox=0.0, oy=0.0, seg=28, n=2.0, wob=0.0, lobes=6):
    """一圈点。n>2 是圆角矩形（超椭圆），wob 给出花瓣状起伏（厨师帽褶子）"""
    pts = []
    for k in range(seg):
        t = TAU * k / seg
        c, s = math.cos(t), math.sin(t)
        if n == 2.0:
            x, y = c, s
        else:
            e = 2.0 / n
            x = (1 if c >= 0 else -1) * abs(c) ** e
            y = (1 if s >= 0 else -1) * abs(s) ** e
        r = 1.0 + wob * math.cos(lobes * t)
        pts.append((ox + rx * x * r, oy + ry * y * r, z))
    return pts


def loft(name, rings, mat, seg=28, smooth=True, cap_lo=True, cap_hi=True):
    """rings: [(z, rx, ry, ox, oy, n, wob)]，按 z 从下往上给"""
    verts, faces = [], []
    for (z, rx, ry, ox, oy, n, wob) in rings:
        verts.extend(ring_pts(z, rx, ry, ox, oy, seg, n, wob))
    for r in range(len(rings) - 1):
        a, b = r * seg, (r + 1) * seg
        for k in range(seg):
            k2 = (k + 1) % seg
            faces.append((a + k, a + k2, b + k2, b + k))
    if cap_lo:
        faces.append(tuple(range(seg - 1, -1, -1)))
    if cap_hi:
        base = (len(rings) - 1) * seg
        faces.append(tuple(base + k for k in range(seg)))
    return _mesh(name, verts, faces, mat, smooth)


def rbox(name, w, h, d, mat, bevel=1.0, n=6.0, seg=32, smooth=False):
    """圆角盒子，中心在原点；bevel 是竖向圆角半径（像素）"""
    rx, ry = w / 2.0, d / 2.0
    b = min(bevel, rx * 0.9, ry * 0.9, h * 0.45)
    z0, z1 = -h / 2.0, h / 2.0
    rings = [
        (z0, rx - b, ry - b, 0, 0, n, 0),
        (z0 + b, rx, ry, 0, 0, n, 0),
        (z1 - b, rx, ry, 0, 0, n, 0),
        (z1, rx - b, ry - b, 0, 0, n, 0),
    ]
    return loft(name, rings, mat, seg=seg, smooth=smooth)


def ball(name, r, mat, loc=(0, 0, 0), scale=(1, 1, 1), seg=20, ring=12):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=ring, radius=r)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(mat)
    ob.location = loc
    ob.scale = scale
    for p in me.polygons:
        p.use_smooth = True
    return link(ob)


def parent(child, piv):
    child.parent = piv
    child.matrix_parent_inverse = Matrix.Identity(4)
    return child


def shade(ob, smooth=True):
    if ob.type != 'MESH':
        return
    for p in ob.data.polygons:
        p.use_smooth = smooth


# ---------------------------------------------------------------- 材质表

def materials_customer():
    return {
        # 这几个名字 JS 会直接改 color，所以给的是「中间调」
        'Shirt': material('Shirt', srgb('#4a86c9'), 0.80),
        'Skin': material('Skin', srgb('#e8b48d'), 0.62),
        'Hair': material('Hair', srgb('#3b2a22'), 0.78),
        'Pants': material('Pants', srgb('#3b4a63'), 0.86),
        'Shoe': material('Shoe', srgb('#4a3c34'), 0.52),
        # 不换色的小件
        'Sole': material('Sole', srgb('#1d1a18'), 0.86),
        'Belt': material('Belt', srgb('#3a2e22'), 0.58),
        'Buckle': material('Buckle', srgb('#8d7a55'), 0.30, 0.85),
        'Eye': material('EyeWhite', srgb('#f1e9dd'), 0.40),
        'Iris': material('Iris', srgb('#2e1d14'), 0.38),
        'Glint': material('Glint', srgb('#ffffff'), 0.30),
        'Mouth': material('Mouth', srgb('#8f423e'), 0.55),
    }


def materials_chef():
    return {
        'Coat': material('ChefCoat', srgb('#d8cdbb'), 0.84),
        'Hat': material('ChefHat', srgb('#e2d9c9'), 0.86),
        'Skin': material('ChefSkin', srgb('#cf9a70'), 0.60),
        'Hair': material('ChefHair', srgb('#2b1f16'), 0.78),
        'Apron': material('ChefApron', srgb('#c0b7a3'), 0.90),
        'Pants': material('ChefPants', srgb('#454b54'), 0.88),
        'Shoe': material('ChefShoe', srgb('#2c2724'), 0.52),
        'Sole': material('ChefSole', srgb('#161311'), 0.88),
        'Scarf': material('ChefScarf', srgb('#8b2a26'), 0.70),
        'Button': material('Button', srgb('#efe6d4'), 0.30),
        'Towel': material('ChefTowel', srgb('#c6bfae'), 0.92),
        'Eye': material('EyeWhite', srgb('#f1e9dd'), 0.40),
        'Iris': material('Iris', srgb('#2e1d14'), 0.38),
        'Glint': material('Glint', srgb('#ffffff'), 0.30),
        'Mouth': material('Mouth', srgb('#8f423e'), 0.55),
    }


# ---------------------------------------------------------------- 头（共用）

# 头骨轮廓：(z 相对中心, rx, ry, 前后偏移)，单位是 10 个「头半径 / 10」
HEAD_PROF = [
    (-1.00, 3.2, 3.7, 0.4),
    (-0.88, 5.4, 6.2, 0.5),
    (-0.70, 7.0, 8.0, 0.3),
    (-0.46, 8.5, 9.3, 0.0),
    (-0.20, 9.5, 10.0, -0.1),
    (0.08, 9.9, 10.3, -0.2),
    (0.36, 9.4, 9.9, -0.2),
    (0.60, 8.2, 8.8, -0.1),
    (0.80, 6.0, 6.6, 0.0),
    (0.95, 3.0, 3.4, 0.0),
]


def head_surface(hr, x_hr, z_hr):
    """头骨在 (x, z) 处的前表面 y —— 五官要贴着这个面放，不能靠猜。
    x_hr / z_hr 都是「头半径的倍数」，返回值同样是倍数（负值 = 朝镜头）"""
    prof = HEAD_PROF
    z = z_hr
    if z <= prof[0][0]:
        seg = (prof[0], prof[1])
    elif z >= prof[-1][0]:
        seg = (prof[-2], prof[-1])
    else:
        seg = (prof[0], prof[1])
        for i in range(len(prof) - 1):
            if prof[i][0] <= z <= prof[i + 1][0]:
                seg = (prof[i], prof[i + 1])
                break
    (z0, rx0, ry0, oy0), (z1, rx1, ry1, oy1) = seg
    k = 0.0 if z1 == z0 else (z - z0) / (z1 - z0)
    rx = (rx0 + (rx1 - rx0) * k) / 10.0
    ry = (ry0 + (ry1 - ry0) * k) / 10.0
    oy = (oy0 + (oy1 - oy0) * k) / 10.0
    r = min(abs(x_hr) / rx, 1.0) if rx > 0 else 1.0
    return oy - ry * math.sqrt(max(0.0, 1.0 - r * r))


def head_base(M, hr):
    """头骨是「上宽下收」的蛋形，不是球；耳鼻眼眉嘴全套"""
    rings = [(hr * t, rx * hr / 10.0, ry * hr / 10.0, 0.0, oy * hr / 10.0, 2.0, 0)
             for (t, rx, ry, oy) in HEAD_PROF]
    head = loft('Head', rings, M['Skin'], seg=32, smooth=True)

    # 耳：扁，贴颧骨
    for s in (-1, 1):
        e = ball('Ear%s' % ('L' if s < 0 else 'R'), hr * 0.19, M['Skin'],
                 loc=(s * hr * 0.97, 0.005 * hr, 0.0),
                 scale=(0.42, 1.0, 1.35), seg=12, ring=8)
        parent(e, head)

    # 眼：不是球，是一片贴着面孔的薄镜片；位置直接由头骨表面算出来
    for s in (-1, 1):
        ex, ez, tilt = s * hr * 0.365, hr * 0.105, s * 0.30
        sy = head_surface(hr, s * 0.365, 0.105) * hr
        eye = ball('Eye%s' % ('L' if s < 0 else 'R'), hr * 0.142, M['Eye'],
                   loc=(ex, sy + hr * 0.010, ez), scale=(1.08, 0.12, 0.86), seg=16, ring=10)
        eye.rotation_euler = (0.0, 0.0, tilt)
        parent(eye, head)
        iris = ball('Iris%s' % ('L' if s < 0 else 'R'), hr * 0.078, M['Iris'],
                    loc=(ex - s * hr * 0.006, sy - hr * 0.014, ez - hr * 0.006),
                    scale=(1.0, 0.09, 1.0), seg=12, ring=8)
        iris.rotation_euler = (0.0, 0.0, tilt)
        parent(iris, head)
        gl = ball('Glint%s' % ('L' if s < 0 else 'R'), hr * 0.022, M['Glint'],
                  loc=(ex - s * hr * 0.038, sy - hr * 0.030, ez + hr * 0.040), seg=8, ring=6)
        parent(gl, head)
        # 眉：细长、顺着眉骨
        bz = 0.245
        by = head_surface(hr, s * 0.365, bz) * hr
        brow = rbox('Brow%s' % ('L' if s < 0 else 'R'), hr * 0.35, hr * 0.062, hr * 0.10,
                    M['Hair'], bevel=hr * 0.030, n=4.0, seg=10)
        brow.location = (ex, by + hr * 0.006, ez + hr * 0.118)
        brow.rotation_euler = (0.0, 0.0, s * 0.26)
        parent(brow, head)
        shade(brow, False)

    # 鼻：从眉间起来，鼻头鼓出来一块
    nose_y = head_surface(hr, 0.0, 0.05) * hr
    nose = loft('Nose', [
        (nose_y + hr * 0.030, hr * 0.10, hr * 0.300, 0, 0, 2.0, 0),
        (nose_y - hr * 0.020, hr * 0.145, hr * 0.330, 0, -hr * 0.010, 2.0, 0),
        (nose_y - hr * 0.075, hr * 0.180, hr * 0.320, 0, -hr * 0.010, 2.0, 0),
        (nose_y - hr * 0.110, hr * 0.130, hr * 0.250, 0, 0, 2.0, 0),
    ], M['Skin'], seg=18)
    nose.location = (0, 0, -hr * 0.02)
    parent(nose, head)

    # 嘴：嘴角微上扬的两片，压在脸上
    my = head_surface(hr, 0.0, -0.40) * hr
    mouth = rbox('Mouth', hr * 0.42, hr * 0.070, hr * 0.10, M['Mouth'],
                 bevel=hr * 0.038, n=4.0, seg=14)
    mouth.location = (0, my + hr * 0.012, -hr * 0.40)
    parent(mouth, head)
    shade(mouth, False)
    lip = rbox('Lip', hr * 0.30, hr * 0.042, hr * 0.09, M['Mouth'],
               bevel=hr * 0.022, n=4.0, seg=12)
    lip.location = (0, my + hr * 0.005, -hr * 0.478)
    parent(lip, head)
    shade(lip, False)
    return head


def hair_set(M, hr, head):
    """Cap 短发（帽壳+刘海+鬓角）、Tail 长发、Bun 丸子头 —— 由 JS 切显隐"""
    # 发盖：只盖头顶，边缘就是干净的发际线，不再去和额头曲面「相切」出锯齿
    cap_rings = []
    for (t, k) in [(0.44, 1.00), (0.56, 1.04), (0.68, 1.04),
                   (0.80, 0.98), (0.90, 0.78), (0.97, 0.44)]:
        cap_rings.append((hr * t, hr * 1.05 * k, hr * 1.07 * k, 0.0, 0.05 * hr, 2.0, 0))
    cap = loft('Cap', cap_rings, M['Hair'], seg=32)

    # 后脑壳：整体往后挪，只露在脑后和耳侧，绝不挡脸
    back = loft('HairBack', [
        (hr * 0.02, hr * 1.02, hr * 1.02, 0, hr * 0.32, 2.0, 0),
        (hr * 0.30, hr * 1.06, hr * 1.05, 0, hr * 0.34, 2.0, 0),
        (hr * 0.56, hr * 1.04, hr * 1.03, 0, hr * 0.31, 2.0, 0),
        (hr * 0.72, hr * 0.96, hr * 0.95, 0, hr * 0.28, 2.0, 0),
    ], M['Hair'], seg=30)

    # 刘海：薄片斜搭在额前，别做成一根横杠
    tuft = rbox('Fringe', hr * 0.46, hr * 0.15, hr * 0.13, M['Hair'],
                bevel=hr * 0.07, n=4.0, seg=16)
    tuft.location = (-hr * 0.26, -hr * 0.905, hr * 0.485)
    tuft.rotation_euler = (0.30, 0.0, 0.55)

    sides = []
    for s in (-1, 1):
        side = rbox('Sideburn%s' % ('L' if s < 0 else 'R'), hr * 0.15, hr * 0.34, hr * 0.40,
                    M['Hair'], bevel=hr * 0.07, n=4.0, seg=12)
        side.location = (s * hr * 0.93, -hr * 0.22, hr * 0.10)
        sides.append(side)

    for ob in [cap, back, tuft] + sides:
        parent(ob, head)
        shade(ob, True)

    tail = loft('Tail', [
        (hr * 0.66, hr * 0.60, hr * 0.40, 0, hr * 0.40, 2.0, 0),
        (hr * 0.16, hr * 0.78, hr * 0.50, 0, hr * 0.48, 2.0, 0),
        (-hr * 0.34, hr * 0.72, hr * 0.46, 0, hr * 0.50, 2.0, 0),
        (-hr * 0.84, hr * 0.54, hr * 0.32, 0, hr * 0.44, 2.0, 0),
        (-hr * 1.14, hr * 0.28, hr * 0.18, 0, hr * 0.38, 2.0, 0),
    ], M['Hair'], seg=22)
    parent(tail, head)

    bun = ball('Bun', hr * 0.40, M['Hair'], loc=(0, hr * 0.26, hr * 0.84),
               scale=(1.0, 0.92, 0.95), seg=16, ring=12)
    parent(bun, head)
    return cap, tail, bun


# ---------------------------------------------------------------- 顾客

def build_customer():
    M = materials_customer()
    root = empty('Customer')

    HIP_Z = 32.0
    SHOULDER_Z = 54.0
    HEAD_Z = 57.5
    HR = 10.2

    # ---- 腿：髋部枢轴；大腿→膝→小腿→鞋，一条线放样出来
    for s in (-1, 1):
        piv = empty('Leg%s' % ('L' if s < 0 else 'R'), (s * 4.8, 0.0, HIP_Z))
        parent(piv, root)
        thigh = loft('Thigh%s' % ('L' if s < 0 else 'R'), [
            (0.0, 6.3, 6.5, 0, -0.4, 2.0, 0),
            (-3.0, 6.1, 6.3, 0, -0.4, 2.0, 0),
            (-9.0, 5.3, 5.5, 0, -0.2, 2.0, 0),
            (-14.0, 4.5, 4.7, 0, 0, 2.0, 0),
        ], M['Pants'], seg=22)
        parent(thigh, piv)
        calf = loft('Calf%s' % ('L' if s < 0 else 'R'), [
            (-14.0, 4.5, 4.7, 0, 0, 2.0, 0),
            (-17.5, 5.0, 5.3, 0, 0.5, 2.0, 0),
            (-21.0, 4.3, 4.5, 0, 0.3, 2.0, 0),
            (-24.4, 3.6, 3.8, 0, 0, 2.0, 0),
        ], M['Pants'], seg=22)
        parent(calf, piv)
        cuff = loft('Cuff%s' % ('L' if s < 0 else 'R'), [
            (-23.4, 3.9, 4.1, 0, 0, 2.0, 0),
            (-25.6, 4.05, 4.25, 0, 0, 2.0, 0),
        ], M['Pants'], seg=22)
        parent(cuff, piv)
        # 鞋：鞋头前伸、鞋脸压低，鞋底单独一条
        sole = loft('Sole%s' % ('L' if s < 0 else 'R'), [
            (-32.0, 3.9, 6.9, 0, -1.5, 4.0, 0),
            (-30.7, 4.1, 7.2, 0, -1.6, 4.0, 0),
        ], M['Sole'], seg=22)
        parent(sole, piv)
        shade(sole, True)
        shoe = loft('Shoe%s' % ('L' if s < 0 else 'R'), [
            (-30.8, 3.9, 7.0, 0, -1.6, 4.0, 0),
            (-29.2, 4.15, 6.9, 0, -1.7, 4.0, 0),
            (-27.2, 4.0, 6.0, 0, -1.0, 4.0, 0),
            (-25.4, 3.7, 4.9, 0, -0.2, 4.0, 0),
        ], M['Shoe'], seg=22)
        parent(shoe, piv)
        shade(shoe, True)
        cap = ball('ToeCap%s' % ('L' if s < 0 else 'R'), 2.3, M['Shoe'],
                   loc=(0, -6.6, -29.4), scale=(1.05, 0.62, 0.50), seg=14, ring=10)
        parent(cap, piv)

    # ---- 裤子：胯到腰；前后都比大腿收一点，别让胯部从两腿之间露出来
    hips = loft('Hips', [
        (24.6, 6.6, 3.4, 0, 0.8, 2.0, 0),
        (28.0, 8.8, 4.4, 0, 0.7, 2.0, 0),
        (31.0, 9.7, 4.8, 0, 0.6, 2.0, 0),
        (34.0, 9.6, 5.0, 0, 0.5, 2.0, 0),
    ], M['Pants'], seg=26)
    parent(hips, root)

    # 皮带：压在裤腰上、露出衬衫下摆
    belt = loft('Belt', [
        (32.2, 9.85, 6.25, 0, 0.15, 2.0, 0),
        (33.9, 9.85, 6.25, 0, 0.15, 2.0, 0),
    ], M['Belt'], seg=26)
    parent(belt, root)
    buckle = rbox('Buckle', 2.8, 1.7, 0.7, M['Buckle'], bevel=0.3, n=5.0, seg=12)
    buckle.location = (0, -6.5, 33.1)
    parent(buckle, root)
    shade(buckle, True)

    # ---- 上衣：下摆有翻边，腰收、胸放，肩线圆
    torso = loft('Torso', [
        (34.2, 9.7, 6.4, 0, 0, 2.0, 0),
        (35.2, 9.9, 6.5, 0, 0, 2.0, 0),
        (39.0, 10.2, 6.8, 0, 0, 2.0, 0),
        (44.0, 10.9, 7.1, 0, -0.2, 2.0, 0),
        (49.0, 11.8, 7.4, 0, -0.35, 2.0, 0),
        (52.5, 12.0, 7.4, 0, -0.3, 2.0, 0),
        (54.5, 11.2, 7.0, 0, -0.2, 2.0, 0),
        (56.5, 8.4, 5.4, 0, 0, 2.0, 0),
    ], M['Shirt'], seg=28)
    parent(torso, root)

    # ---- 领口：后领圈 + 两片翻领
    collar = loft('Collar', [
        (55.3, 5.4, 4.2, 0, 0.2, 3.0, 0),
        (58.2, 6.9, 5.1, 0, 0.1, 3.0, 0),
    ], M['Shirt'], seg=22)
    parent(collar, root)
    for s in (-1, 1):
        lap = rbox('Lapel%s' % ('L' if s < 0 else 'R'), 3.6, 5.2, 0.9, M['Shirt'],
                   bevel=0.7, n=5.0, seg=12)
        lap.location = (s * 2.9, -6.05, 53.2)
        lap.rotation_euler = (0.0, s * 0.30, 0.0)
        parent(lap, root)
        shade(lap, False)

    # ---- 手臂：袖山做成圆顶（不用单独的肩球，否则像装了护甲），袖子到肘
    for s in (-1, 1):
        piv = empty('Arm%s' % ('L' if s < 0 else 'R'), (s * 11.2, 0.0, SHOULDER_Z))
        parent(piv, root)
        sleeve = loft('Sleeve%s' % ('L' if s < 0 else 'R'), [
            (0.7, 1.6, 1.6, 0, 0, 2.0, 0),
            (0.1, 4.4, 4.4, 0, 0.05, 2.0, 0),
            (-1.6, 5.2, 5.2, 0, 0.1, 2.0, 0),
            (-6.5, 5.0, 5.0, 0, 0.1, 2.0, 0),
            (-10.0, 4.9, 4.9, 0, 0, 2.0, 0),
        ], M['Shirt'], seg=20)
        parent(sleeve, piv)
        roll = loft('Roll%s' % ('L' if s < 0 else 'R'), [
            (-9.6, 5.0, 5.0, 0, 0, 2.0, 0),
            (-11.4, 5.1, 5.1, 0, 0, 2.0, 0),
        ], M['Shirt'], seg=20)
        parent(roll, piv)
        fore = loft('Forearm%s' % ('L' if s < 0 else 'R'), [
            (-11.0, 3.85, 3.85, 0, 0, 2.0, 0),
            (-15.0, 3.75, 3.75, 0, 0, 2.0, 0),
            (-20.0, 3.2, 3.2, 0, 0, 2.0, 0),
            (-23.2, 3.0, 3.0, 0, 0, 2.0, 0),
        ], M['Skin'], seg=20)
        parent(fore, piv)
        hand = loft('Hand%s' % ('L' if s < 0 else 'R'), [
            (-23.2, 2.9, 2.5, 0, 0, 3.0, 0),
            (-25.2, 3.7, 3.0, 0, 0, 3.0, 0),
            (-27.4, 3.1, 2.5, 0, 0, 3.0, 0),
            (-28.2, 1.7, 1.6, 0, 0, 3.0, 0),
        ], M['Skin'], seg=16)
        parent(hand, piv)
        thumb = ball('Thumb%s' % ('L' if s < 0 else 'R'), 1.3, M['Skin'],
                     loc=(s * 2.3, -1.8, -26.2), scale=(1.0, 0.9, 1.5), seg=10, ring=8)
        parent(thumb, piv)

    # ---- 脖子 + 头
    neck = loft('Neck', [
        (54.0, 3.8, 3.8, 0, 0, 2.0, 0),
        (59.0, 3.7, 3.7, 0, 0, 2.0, 0),
    ], M['Skin'], seg=18)
    parent(neck, root)
    head = head_base(M, HR)
    head.location = (0.0, 0.0, HEAD_Z + HR)
    parent(head, root)
    hair_set(M, HR, head)

    return root


# ---------------------------------------------------------------- 厨师

def build_chef():
    M = materials_chef()
    root = empty('Chef')

    HIP_Z = 36.0
    SHOULDER_Z = 63.0
    HEAD_Z = 66.5
    HR = 9.4

    # ---- 腿：深色长裤，裤脚略收
    for s in (-1, 1):
        piv = empty('Leg%s' % ('L' if s < 0 else 'R'), (s * 5.6, 0.0, HIP_Z))
        parent(piv, root)
        thigh = loft('Thigh%s' % ('L' if s < 0 else 'R'), [
            (0.0, 6.4, 6.6, 0, 0, 2.0, 0),
            (-5.0, 6.2, 6.4, 0, 0, 2.0, 0),
            (-10.0, 5.4, 5.6, 0, 0, 2.0, 0),
            (-15.0, 4.8, 5.0, 0, 0, 2.0, 0),
        ], M['Pants'], seg=22)
        parent(thigh, piv)
        calf = loft('Calf%s' % ('L' if s < 0 else 'R'), [
            (-15.0, 4.8, 5.0, 0, 0, 2.0, 0),
            (-19.0, 5.3, 5.5, 0, 0.5, 2.0, 0),
            (-25.0, 4.4, 4.6, 0, 0.3, 2.0, 0),
            (-28.6, 4.0, 4.2, 0, 0, 2.0, 0),
        ], M['Pants'], seg=22)
        parent(calf, piv)
        cuff = loft('Cuff%s' % ('L' if s < 0 else 'R'), [
            (-27.6, 4.2, 4.4, 0, 0, 2.0, 0),
            (-29.8, 4.3, 4.5, 0, 0, 2.0, 0),
        ], M['Pants'], seg=22)
        parent(cuff, piv)
        # 厨房鞋：厚底、圆头
        sole = loft('Sole%s' % ('L' if s < 0 else 'R'), [
            (-36.0, 4.2, 7.4, 0, -1.8, 4.0, 0),
            (-34.4, 4.5, 7.8, 0, -1.9, 4.0, 0),
        ], M['Sole'], seg=22)
        parent(sole, piv)
        shade(sole, True)
        shoe = loft('Shoe%s' % ('L' if s < 0 else 'R'), [
            (-34.6, 4.4, 7.6, 0, -1.8, 4.0, 0),
            (-33.0, 4.7, 7.4, 0, -2.0, 4.0, 0),
            (-31.0, 4.6, 6.6, 0, -1.2, 4.0, 0),
            (-29.6, 4.2, 5.2, 0, -0.4, 4.0, 0),
        ], M['Shoe'], seg=22)
        parent(shoe, piv)
        shade(shoe, True)
        cap = ball('ToeCap%s' % ('L' if s < 0 else 'R'), 2.5, M['Shoe'],
                   loc=(0, -7.2, -33.4), scale=(1.05, 0.62, 0.48), seg=14, ring=10)
        parent(cap, piv)

    # ---- 躯干：中年体型，肚子略鼓但肩宽；下摆外扩盖住裤腰
    torso = loft('Torso', [
        (28.6, 11.9, 8.0, 0, 0.2, 2.0, 0),   # 下摆翻边
        (31.0, 11.4, 7.6, 0, 0.2, 2.0, 0),
        (35.0, 11.9, 8.2, 0, 0.4, 2.0, 0),
        (40.0, 12.3, 8.8, 0, 0.6, 2.0, 0),   # 肚子
        (46.0, 12.0, 8.5, 0, 0.3, 2.0, 0),
        (52.0, 12.7, 8.2, 0, -0.3, 2.0, 0),
        (58.0, 13.7, 8.0, 0, -0.5, 2.0, 0),  # 胸
        (63.0, 13.2, 7.6, 0, -0.3, 2.0, 0),  # 肩
        (66.0, 9.0, 5.4, 0, 0, 2.0, 0),
    ], M['Coat'], seg=30)
    parent(torso, root)

    # 双排扣：两列三颗，落在围裙胸兜两侧
    for s in (-1, 1):
        for i, z in enumerate((45.0, 50.0, 55.0)):
            btn = ball('Button%d%s' % (i, 'L' if s < 0 else 'R'), 0.95, M['Button'],
                       loc=(s * 7.4, -8.75 + (0.20 if z > 47 else 0.0), z),
                       scale=(1.0, 0.5, 1.0), seg=10, ring=8)
            parent(btn, root)

    # ---- 围裙：窄胸兜 + 大裙摆 + 两条肩带 + 口袋
    apron = loft('Apron', [
        (17.0, 8.6, 0.5, 0, -7.7, 4.0, 0),
        (24.0, 9.4, 0.5, 0, -8.1, 4.0, 0),
        (36.0, 9.7, 0.5, 0, -8.5, 4.0, 0),
        (44.0, 9.0, 0.5, 0, -8.5, 4.0, 0),
        (47.4, 6.2, 0.5, 0, -8.3, 4.0, 0),
        (50.4, 5.3, 0.5, 0, -8.0, 4.0, 0),
    ], M['Apron'], seg=26, smooth=True)
    parent(apron, root)
    for s in (-1, 1):
        strap = rbox('ApronStrap%s' % ('L' if s < 0 else 'R'), 2.2, 11.6, 0.7, M['Apron'],
                     bevel=0.35, n=5.0, seg=12)
        strap.location = (s * 4.2, -8.72, 55.0)
        strap.rotation_euler = (0.10, s * 0.07, 0.0)
        parent(strap, root)
        shade(strap, True)
    tie = loft('ApronTie', [
        (43.6, 12.6, 9.0, 0, 0.2, 2.0, 0),
        (45.6, 12.6, 9.0, 0, 0.2, 2.0, 0),
    ], M['Apron'], seg=28)
    parent(tie, root)
    pocket = rbox('ApronPocket', 10.2, 7.4, 0.9, M['Apron'], bevel=0.45, n=5.0, seg=16)
    pocket.location = (0, -9.2, 29.0)
    parent(pocket, root)
    shade(pocket, False)

    # 领巾：脖子上一圈，从立领口露出来，前面打一个结
    scarf = loft('Scarf', [
        (63.6, 5.35, 5.30, 0, 0.1, 2.0, 0),
        (66.2, 5.25, 5.20, 0, 0.1, 2.0, 0),
    ], M['Scarf'], seg=20)
    parent(scarf, root)
    knot = ball('ScarfKnot', 1.6, M['Scarf'], loc=(0, -5.3, 64.2), scale=(1.25, 0.85, 0.9), seg=10, ring=8)
    parent(knot, root)

    # 立领
    collar = loft('Collar', [
        (65.0, 5.5, 4.6, 0, 0.2, 3.0, 0),
        (68.2, 6.4, 5.2, 0, 0.1, 3.0, 0),
    ], M['Coat'], seg=22)
    parent(collar, root)

    # ---- 手臂：袖山圆顶 + 卷到肘的袖子
    for s in (-1, 1):
        piv = empty('Arm%s' % ('L' if s < 0 else 'R'), (s * 12.4, 0.0, SHOULDER_Z))
        parent(piv, root)
        sleeve = loft('Sleeve%s' % ('L' if s < 0 else 'R'), [
            (0.9, 1.7, 1.7, 0, 0, 2.0, 0),
            (0.2, 5.0, 5.0, 0, 0.05, 2.0, 0),
            (-1.4, 5.9, 5.9, 0, 0.1, 2.0, 0),
            (-9.0, 5.4, 5.4, 0, 0.1, 2.0, 0),
            (-12.4, 5.2, 5.2, 0, 0, 2.0, 0),
        ], M['Coat'], seg=20)
        parent(sleeve, piv)
        roll = loft('Roll%s' % ('L' if s < 0 else 'R'), [
            (-12.0, 5.4, 5.4, 0, 0, 2.0, 0),
            (-14.4, 5.5, 5.5, 0, 0, 2.0, 0),
        ], M['Coat'], seg=20)
        parent(roll, piv)
        fore = loft('Forearm%s' % ('L' if s < 0 else 'R'), [
            (-14.2, 4.35, 4.35, 0, 0, 2.0, 0),
            (-18.0, 4.25, 4.25, 0, 0, 2.0, 0),
            (-23.0, 3.7, 3.7, 0, 0, 2.0, 0),
            (-25.6, 3.4, 3.4, 0, 0, 2.0, 0),
        ], M['Skin'], seg=20)
        parent(fore, piv)
        hand = loft('Hand%s' % ('L' if s < 0 else 'R'), [
            (-25.6, 3.2, 2.8, 0, 0, 3.0, 0),
            (-27.8, 4.0, 3.3, 0, -0.2, 3.0, 0),
            (-30.4, 3.3, 2.8, 0, -0.2, 3.0, 0),
            (-31.4, 1.8, 1.7, 0, 0, 3.0, 0),
        ], M['Skin'], seg=16)
        parent(hand, piv)
        thumb = ball('Thumb%s' % ('L' if s < 0 else 'R'), 1.35, M['Skin'],
                     loc=(s * 2.4, -1.9, -28.6), scale=(1.0, 0.9, 1.5), seg=10, ring=8)
        parent(thumb, piv)

    # ---- 脖子 + 头
    neck = loft('Neck', [
        (62.0, 4.1, 4.1, 0, 0, 2.0, 0),
        (67.0, 3.9, 3.9, 0, 0, 2.0, 0),
    ], M['Skin'], seg=18)
    parent(neck, root)
    head = head_base(M, HR)
    head.location = (0.0, 0.0, HEAD_Z + HR)
    parent(head, root)

    # 短发：后脑 + 鬓角（帽子压着，不遮额头）
    back = loft('HairBack', [
        (HR * 0.02, HR * 0.99, HR * 1.01, 0, HR * 0.10, 2.0, 0),
        (HR * 0.34, HR * 1.01, HR * 1.03, 0, HR * 0.12, 2.0, 0),
        (HR * 0.60, HR * 0.94, HR * 0.96, 0, HR * 0.10, 2.0, 0),
    ], M['Hair'], seg=28)
    parent(back, head)
    for s in (-1, 1):
        side = rbox('Sideburn%s' % ('L' if s < 0 else 'R'), HR * 0.10, HR * 0.28, HR * 0.24,
                    M['Hair'], bevel=HR * 0.05, n=4.0, seg=12)
        side.location = (s * HR * 0.855, -HR * 0.16, HR * 0.02)
        parent(side, head)
    # 小胡子
    _my = head_surface(HR, 0.15, -0.245) * HR
    for s in (-1, 1):
        mus = ball('Mustache%s' % ('L' if s < 0 else 'R'), HR * 0.100, M['Hair'],
                   loc=(s * HR * 0.140, _my + HR * 0.006, -HR * 0.245),
                   scale=(1.9, 0.42, 0.30), seg=10, ring=8)
        mus.rotation_euler = (0.0, 0.0, s * 0.28)
        parent(mus, head)

    # ---- 厨师帽：矮帽箍 + 高帽身，帽身带褶（wob）
    band = loft('HatBand', [
        (HR * 0.62, HR * 1.02, HR * 1.02, 0, 0.05, 2.0, 0),
        (HR * 1.30, HR * 1.01, HR * 1.01, 0, 0.05, 2.0, 0),
    ], M['Hat'], seg=32)
    parent(band, head)
    puff = loft('HatPuff', [
        (HR * 1.28, HR * 1.01, HR * 1.01, 0, 0.05, 2.0, 0.000),
        (HR * 1.44, HR * 1.10, HR * 1.10, 0, 0.05, 2.0, 0.022),
        (HR * 1.64, HR * 1.17, HR * 1.17, 0, 0.05, 2.0, 0.040),
        (HR * 1.88, HR * 1.17, HR * 1.17, 0, 0.05, 2.0, 0.050),
        (HR * 2.10, HR * 1.06, HR * 1.06, 0, 0.05, 2.0, 0.035),
        (HR * 2.28, HR * 0.78, HR * 0.78, 0, 0.05, 2.0, 0.012),
        (HR * 2.36, HR * 0.40, HR * 0.40, 0, 0.05, 2.0, 0.000),
    ], M['Hat'], seg=48)
    parent(puff, head)

    return root


# ---------------------------------------------------------------- 导出

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export(name, root):
    out_dir = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                            '..', '..', 'public', 'models'))
    os.makedirs(out_dir, exist_ok=True)
    out = os.path.join(out_dir, name + '.glb')
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format='GLB',
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    tris = 0
    for o in meshes:
        o.data.calc_loop_triangles()
        tris += len(o.data.loop_triangles)
    print('%s: OBJECTS=%d MESH=%d TRIS=%d GLB=%d bytes' % (
        name, len(bpy.data.objects), len(meshes), tris, os.path.getsize(out)))


def main():
    reset()
    export('customer', build_customer())
    reset()
    export('chef', build_chef())


main()
