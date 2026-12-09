"""
用 Blender 建「后厨」，导出 kitchen.glb 给游戏用
=================================================
关键：坐标不是随便摆的，而是**直接按游戏的世界坐标建**。

游戏用的是 55° 俯视的正交相机，屏幕坐标到世界坐标有一组固定换算：

    world.x = px - 640
    world.z = (py - 380) / cos55°          （py 是屏幕 y，往下为正）
    world.y = h / sin55°                   （h 是屏幕上的「高度像素」）

Blender 是 Z 轴朝上，glTF 导出时会转成 Y 轴朝上（blender +Z → glTF +Y，
blender -Y → glTF +Z），所以这里的世界点写成：

    X = px - 640
    Y = -(py - 380) / cos55°
    Z = h / sin55°

于是导出的 glb 丢进 three.js 之后，和原来程序化生成的地板 / 柜台 / 桌椅
自动对齐，不需要在 JS 里再补偿任何偏移。这也是为什么本文件里所有尺寸
都写成「屏幕像素」——它和 scene3d.js 里的 wx/wy/wd 是同一套尺子。

运行：
    blender.exe -b --factory-startup --python tools/blender/build_kitchen.py
"""

import bpy
import bmesh
import math
import os
from mathutils import Matrix, Vector

# ---------------------------------------------------------------- 坐标换算

COS = math.cos(math.radians(55))
SIN = math.sin(math.radians(55))
ORIGIN_X = 640
ORIGIN_Y = 380


def bx(px):
    return px - ORIGIN_X


def by(py):
    """屏幕 y（向下）→ Blender 的 Y（朝镜头为 +Z，所以这里取负）"""
    return -((py - ORIGIN_Y) / COS)


def bz(h):
    """屏幕上的高度像素 → Blender 的 Z（真实高度 = 像素 / sin55°）"""
    return h / SIN


# ---------------------------------------------------------------- 材质

def material(name, color, rough=0.6, metal=0.0, emis=None, emis_str=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emis is not None:
        bsdf.inputs['Emission Color'].default_value = (*emis, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emis_str
    m.diffuse_color = (*color, 1.0)
    return m


M = {}


def build_materials():
    # 后厨的外壳必须比餐厅亮，但不能亮成一张白纸：
    # 餐厅墙面 albedo 只有 0.15 左右，这套原来给到 0.68~0.80，
    # 在 ACES + 曝光 1.04 下会直接顶到白，整间像贴了张纸片。
    # 现在不锈钢压到 0.36 上下、白瓷砖压到 0.52 并往暖色偏半档，
    # 亮度差靠灯光去拉，而不是靠 albedo 硬顶。
    # 金属度是关键：0.85 的不锈钢在「暗房间」里没有东西可反射，
    # 漫反射几乎为零 —— 无论打多少盏灯，正面都是黑的。
    # 压到 0.45 左右，漫反射才接得住光，形体（倒角、折边、面板缝）才露出来。
    M['steel'] = material('Steel', (0.430, 0.442, 0.462), 0.34, 0.45)
    M['steel_dark'] = material('SteelDark', (0.168, 0.172, 0.186), 0.46, 0.42)
    M['steel_worn'] = material('SteelWorn', (0.310, 0.314, 0.330), 0.46, 0.42)
    # 台面比柜体亮一档：55° 俯视下台面是唯一大面积接光的水平面，
    # 用同一个材质会让「台面 / 正面」糊成一整块灰。
    M['steel_top'] = material('SteelTop', (0.545, 0.552, 0.568), 0.26, 0.50)
    # 油烟罩压到最暗：它是一块大剪影，亮了就抢主体
    M['steel_hood'] = material('SteelHood', (0.150, 0.152, 0.162), 0.55, 0.32)
    M['iron'] = material('CastIron', (0.052, 0.048, 0.048), 0.72, 0.25)
    M['brass'] = material('Brass', (0.620, 0.462, 0.228), 0.26, 0.92)
    M['tile'] = material('TileWhite', (0.620, 0.568, 0.486), 0.36, 0.0)
    M['grout'] = material('Grout', (0.058, 0.048, 0.040), 0.94, 0.0)
    M['floor_tile'] = material('FloorTile', (0.190, 0.146, 0.122), 0.80, 0.0)
    M['floor_grout'] = material('FloorGrout', (0.155, 0.120, 0.105), 0.95, 0.0)
    M['wood'] = material('Wood', (0.330, 0.200, 0.120), 0.62, 0.0)
    M['wood_dark'] = material('WoodDark', (0.190, 0.115, 0.075), 0.70, 0.0)
    M['wood_light'] = material('WoodLight', (0.560, 0.400, 0.240), 0.66, 0.0)
    M['bun'] = material('Bun', (0.680, 0.455, 0.205), 0.82, 0.0)
    M['tomato'] = material('Tomato', (0.700, 0.105, 0.080), 0.42, 0.0)
    M['lettuce'] = material('Lettuce', (0.300, 0.520, 0.180), 0.68, 0.0)
    M['patty'] = material('Patty', (0.285, 0.155, 0.095), 0.78, 0.0)
    M['cream'] = material('Cream', (0.760, 0.712, 0.620), 0.50, 0.0)
    M['paper'] = material('Paper', (0.820, 0.792, 0.720), 0.88, 0.0)
    M['rubber'] = material('Rubber', (0.060, 0.055, 0.055), 0.95, 0.0)
    M['oil'] = material('Oil', (0.420, 0.260, 0.090), 0.20, 0.0)
    M['glass'] = material('Glass', (0.480, 0.560, 0.600), 0.12, 0.55)
    M['ember'] = material('Ember', (1.0, 0.480, 0.140), 0.4, 0.0,
                          emis=(1.0, 0.430, 0.110), emis_str=1.0)
    M['hood_light'] = material('HoodLight', (1.0, 0.870, 0.640), 0.3, 0.0,
                               emis=(1.0, 0.820, 0.560), emis_str=1.0)


# ---------------------------------------------------------------- 几何工具

def new_obj(name, bm, mat):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(mat)
    bpy.context.collection.objects.link(ob)
    return ob


def box(name, x, y, w, d, h, z0, mat, bevel=0.0):
    """x/y 是屏幕上的底面中心，w/d/h 是屏幕像素尺寸，z0 是底面离地高度"""
    bm = bmesh.new()
    sx, sy, sz = w, d / COS, bz(h)
    cx, cy, cz = bx(x), by(y), bz(z0 + h / 2.0)
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x = v.co.x * sx + cx
        v.co.y = v.co.y * sy + cy
        v.co.z = v.co.z * sz + cz
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
                        offset=bevel, segments=2, profile=0.5, affect='EDGES',
                        clamp_overlap=True)
    return new_obj(name, bm, mat)


def tube(name, x, y, r, h, z0, mat, seg=20, r2=None, axis='Z', length=None):
    """竖直圆柱；axis='X' 时变成沿 x 方向的横杆（长 length）"""
    bm = bmesh.new()
    depth = bz(h) if axis == 'Z' else length
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=seg,
        radius1=r, radius2=(r if r2 is None else r2), depth=depth,
        matrix=Matrix.Identity(4) if axis == 'Z'
        else Matrix.Rotation(math.pi / 2, 4, 'Y'),
    )
    off = Vector((bx(x), by(y), bz(z0 + (h if axis == 'Z' else 0) / 2.0)))
    for v in bm.verts:
        v.co += off
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm, mat)


def sphere(name, x, y, r, z0, mat, seg=14):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg // 2), radius=r)
    off = Vector((bx(x), by(y), bz(z0)))
    for v in bm.verts:
        v.co += off
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm, mat)


def tile_field(name, x0, x1, y0, y1, tw, th, gap, z0, mat_out, mat_gap):
    """一片瓷砖：外框用砖缝色垫底，砖块一块块铺上去（合并成一个物体）"""
    ob = box(name + '_grout', (x0 + x1) / 2, (y0 + y1) / 2,
             x1 - x0, y1 - y0, 1.4, z0 - 1.4, mat_gap)
    bm = bmesh.new()
    cols = max(1, int(round((x1 - x0) / (tw + gap))))
    rows = max(1, int(round((y1 - y0) / (th + gap))))
    cw = (x1 - x0 - gap * (cols - 1)) / cols
    ch = (y1 - y0 - gap * (rows - 1)) / rows
    for i in range(cols):
        for j in range(rows):
            cx = x0 + cw / 2 + i * (cw + gap)
            cy = y0 + ch / 2 + j * (ch + gap)
            mtx = (Matrix.Translation(Vector((bx(cx), by(cy), bz(z0))))
                   @ Matrix.Diagonal(Vector((cw, ch / COS, bz(1.6), 1.0))))
            bmesh.ops.create_cube(bm, size=1.0, matrix=mtx)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    new_obj(name, bm, mat_out)
    return ob


# ---------------------------------------------------------------- 后厨尺度

KX0, KX1 = 500.0, 962.0        # 后厨的横向范围（屏幕 x）
Y_FAR = 150.0                  # 后墙所在的屏幕 y
Y_PASS = 276.0                 # 传菜台沿：再靠前 14px，设备脚下那条地砖才露得出来
PASS_H = 14.0                  # 只做一道台沿：再高整间后厨就被挡成一排柜子


# ---------------------------------------------------------------- 建筑外壳

def build_shell():
    # 左侧回墙：没有它，从餐厅望过去后厨是一排凭空立着的柜子，
    # 左边直接漏进黑场里。薄薄一道板即可（正交 55° 下它只是一条竖边），
    # 但「有墙角」这件事一存在，空间就闭合了。
    box('left_return', KX0 - 4, (Y_FAR + Y_PASS) / 2,
        9, Y_PASS - Y_FAR, 214, 0, M['wood_dark'])
    box('left_return_trim', KX0 - 4, Y_PASS - 6,
        11, 3, 214, 0, M['wood'])

    # 后厨地砖：深色方砖 + 灰缝。区域从矮墙一直到后墙
    tile_field('floor', KX0, KX1, Y_FAR, Y_PASS, 22, 20, 1.6, 0.6,
               M['floor_tile'], M['floor_grout'])


def build_tiled_wall():
    """竖起来的墙砖：在 YZ 平面上排砖，Z 是高度"""
    bm = bmesh.new()
    tw, th, gap = 30.0, 13.0, 2.4
    cols = int(round((KX1 - KX0) / (tw + gap)))
    rows = int(round(214 / (th + gap)))
    cw = (KX1 - KX0 - gap * (cols - 1)) / cols
    ch = (214 - gap * (rows - 1)) / rows
    for i in range(cols):
        for j in range(rows):
            cx = KX0 + cw / 2 + i * (cw + gap)
            cz = ch / 2 + j * (ch + gap)
            # 每行错半块，才是地铁砖的错缝
            if j % 2 == 1:
                cx += (cw + gap) / 2
                if cx + cw / 2 > KX1:
                    continue
            mtx = (Matrix.Translation(Vector((bx(cx), by(Y_FAR + 2.0), bz(cz))))
                   @ Matrix.Diagonal(Vector((cw, 4.0, bz(ch - gap * 0.6), 1.0))))
            bmesh.ops.create_cube(bm, size=1.0, matrix=mtx)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    new_obj('wall_tiles', bm, M['tile'])

    # 后墙底板（砖缝的颜色从缝里透出来）
    box('far_wall_backing', (KX0 + KX1) / 2, Y_FAR + 0.5,
        KX1 - KX0, 9, 216, 0, M['grout'])
    # 后墙上沿压顶
    box('far_wall_cap', (KX0 + KX1) / 2, Y_FAR + 4,
        KX1 - KX0 + 8, 14, 5, 210, M['steel_worn'])
    # 封檐板 + 一条暖色压线：瓷砖墙到此为止，上面是吊顶。
    # 没有这一段，瓷砖在山一样平的地方被画面齐刷刷切掉，像贴纸。
    box('soffit_band', (KX0 + KX1) / 2, Y_FAR + 1,
        KX1 - KX0 + 8, 10, 46, 214, M['wood_dark'])
    box('soffit_trim', (KX0 + KX1) / 2, Y_FAR + 5.6,
        KX1 - KX0 + 8, 2.4, 2.2, 213, M['brass'])


def build_pass():
    # 传菜矮墙：面向客人的一侧是木饰面（和点单台同色系），顶面不锈钢
    box('pass_front', (KX0 + KX1) / 2, Y_PASS, KX1 - KX0, 9, PASS_H - 4, 0, M['wood_dark'])
    box('pass_top', (KX0 + KX1) / 2, Y_PASS, KX1 - KX0 + 6, 15, 4, PASS_H - 4, M['steel_top'])
    # 台面上沿着一条黄铜压边，接住柜台的黄铜
    box('pass_brass', (KX0 + KX1) / 2, Y_PASS + 7.0,
        KX1 - KX0 + 6, 2.2, 1.6, PASS_H - 4, M['brass'])
    # 传菜台内侧的挡水沿
    box('pass_splash', (KX0 + KX1) / 2, Y_PASS - 6,
        KX1 - KX0, 2.4, 8, PASS_H, M['steel_worn'])

    # 传菜台上的餐具：一摞盘子 + 两个保温灯下的出餐盘
    for i in range(4):
        tube('pass_plate_%d' % i, 760, Y_PASS, 11, 1.6, PASS_H + i * 1.7, M['cream'], 18)
    for i, px in enumerate((600, 880)):
        tube('pass_serve_%d' % i, px, Y_PASS - 2, 12, 2.0, PASS_H, M['cream'], 18)
    # 出餐铃
    tube('bell_base', 828, Y_PASS - 1, 5.5, 1.6, PASS_H, M['brass'], 14)
    sphere('bell_dome', 828, Y_PASS - 1, 6.2, PASS_H + 1.4, M['brass'], 14)
    tube('bell_stem', 828, Y_PASS - 1, 1.2, 3.2, PASS_H + 7.2, M['brass'], 8)


# ---------------------------------------------------------------- 灶台与油烟罩

def build_range():
    x0, x1 = 548.0, 700.0
    y0, y1 = 196.0, 246.0
    # 灶体：304 不锈钢柜，正面一块铸铁门板
    box('range_body', (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, 44, 0, M['steel'])
    box('range_kick', (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) - 6, (y1 - y0) - 6, 6, 0, M['steel_dark'])
    box('range_door', (x0 + x1) / 2, y1 - 2, (x1 - x0) - 14, 4, 30, 6, M['steel_dark'])
    box('range_handle', (x0 + x1) / 2, y1 + 1, (x1 - x0) - 26, 3.4, 3.4, 18, M['steel'], bevel=0.6)
    # 台面：厚钢板 + 前沿挡
    box('range_top', (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0 + 4, y1 - y0 + 4, 4, 44, M['steel_top'])
    box('range_front_lip', (x0 + x1) / 2, y1 + 2, x1 - x0 + 4, 3, 6, 44, M['steel'])

    # 六个炉头：铸铁盘 + 炉架
    burners = [(x0 + 26 + i * 25.5, y0 + 16) for i in range(3)]
    burners += [(x0 + 26 + i * 25.5, y0 + 34) for i in range(3)]
    for i, (cx, cy) in enumerate(burners):
        tube('burner_%d' % i, cx, cy, 9.0, 3.0, 48, M['iron'], 14)
        tube('burner_ring_%d' % i, cx, cy, 11.0, 1.6, 46.6, M['steel_dark'], 14)
        for k in range(4):
            ang = k * math.pi / 2 + math.pi / 4
            box('grate_%d_%d' % (i, k),
                cx + math.cos(ang) * 5.2, cy + math.sin(ang) * 5.2,
                9.0, 2.2, 2.2, 50, M['iron'])

    # 灶上：一口汤锅 + 一把平底锅
    tube('pot_body', x0 + 38, y0 + 22, 15, 20, 50, M['steel_worn'], 22)
    tube('pot_lid', x0 + 38, y0 + 22, 15.5, 3, 70, M['steel'], 22)
    tube('pot_knob', x0 + 38, y0 + 22, 3, 3, 73, M['wood_dark'], 10)
    tube('pan_body', x0 + 92, y0 + 22, 13, 5, 50, M['iron'], 22)
    box('pan_handle', x0 + 92 + 16, y0 + 22, 22, 3.6, 2.4, 52, M['iron'])
    # 锅里的汤 / 油面
    tube('pot_soup', x0 + 38, y0 + 22, 13.4, 1.2, 66, M['oil'], 20)

    # 灶台背后的不锈钢挡板（油点溅上去擦得干净的那种）
    box('range_splash', (x0 + x1) / 2, Y_FAR + 6.4, (x1 - x0) + 10, 3, 84, 0, M['steel_worn'])

    # 油烟罩：一个倒扣的罩子 + 挡油网 + 往上爬到顶的排烟管
    hx0, hx1 = x0 - 6, x1 + 6
    # 罩子原来是 98 宽 × 58 深 × 46 厚，在正交 55° 下是一整面灰墙，
    # 把灶台、锅、炉头全挡住了。收成 84×40×32 并抬到 86 起，
    # 罩下才留得出「看得见炉头」的那段高度。
    box('hood_body', (hx0 + hx1) / 2, 206, hx1 - hx0, 40, 32, 86, M['steel_hood'])
    box('hood_lip', (hx0 + hx1) / 2, 224, hx1 - hx0 + 4, 4.4, 6, 84, M['steel_top'])
    # 灶台右侧的窄搁板：油瓶、香料罐。左半墙上半原来是整片空墙，
    # 补几个小剪影，视线才有落点
    box('spice_shelf', x1 + 26, Y_FAR + 8, 52, 12, 2.4, 104, M['steel_top'])
    for i, sx in enumerate((x1 + 8, x1 + 24, x1 + 40)):
        tube('oil_bottle_%d' % i, sx, Y_FAR + 8, 3.4, 14 if i != 1 else 11, 106,
             M['oil'] if i == 1 else M['glass'], 12)
        tube('oil_cap_%d' % i, sx, Y_FAR + 8, 1.6, 3, 120 if i != 1 else 117, M['steel_dark'], 8)
    for i, sx in enumerate((x1 + 52, x1 + 66)):
        tube('spice_jar_%d' % i, sx, Y_FAR + 8, 4.2, 9, 106, M['cream'], 12)
        tube('spice_lid_%d' % i, sx, Y_FAR + 8, 4.4, 1.8, 115, M['wood_dark'], 12)

    # 挡油网：几条横棱，罩子内部才有层次，不是一块铁皮
    for i in range(3):
        box('hood_filter_%d' % i, (hx0 + hx1) / 2, 212 + i * 8, hx1 - hx0 - 12, 1.4, 26, 86, M['steel_dark'])
    box('hood_lightstrip', (hx0 + hx1) / 2, 220, hx1 - hx0 - 34, 5, 2.6, 85, M['hood_light'])
    # 排烟管
    # 排烟管一定要穿出墙顶：原来只到 204，墙顶 214，中间那 10px 缺口
    # 在画面上就是一条硬缝，罩子像悬在半空
    box('flue', (hx0 + hx1) / 2, 204, 46, 28, 100, 118, M['steel_hood'])
    box('flue_collar', (hx0 + hx1) / 2, 204, 52, 34, 3, 116, M['steel_top'])
    # 罩子下沿挂着的两口锅（厨房里最出味道的剪影）
    for i, px in enumerate((x0 + 18, x0 + 132)):
        box('hang_rod_%d' % i, px, 214, 1.6, 1.6, 8, 86, M['steel'])
        tube('hang_pan_%d' % i, px, 214, 8.5, 3.0, 78, M['iron'], 18)
        box('hang_pan_handle_%d' % i, px, 214 - 11, 2.0, 13, 2.0, 79, M['iron'])


# ---------------------------------------------------------------- 炸炉 / 备餐 / 水槽

def build_fryer():
    x0, x1 = 706.0, 774.0
    y0, y1 = 200.0, 246.0
    box('fryer_body', (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, 44, 0, M['steel'])
    box('fryer_kick', (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) - 6, (y1 - y0) - 6, 6, 0, M['steel_dark'])
    # 油槽 + 油面
    box('fryer_vat', (x0 + x1) / 2, (y0 + y1) / 2 - 2, (x1 - x0) - 18, (y1 - y0) - 20, 5, 44, M['steel_dark'])
    box('fryer_oil', (x0 + x1) / 2, (y0 + y1) / 2 - 2, (x1 - x0) - 22, (y1 - y0) - 24, 1.6, 47, M['oil'])
    # 两个炸篮：框 + 提手
    for i, px in enumerate((x0 + 18, x0 + 50)):
        box('basket_%d' % i, px, (y0 + y1) / 2 - 2, 26, 22, 14, 48, M['steel_dark'])
        box('basket_handle_%d' % i, px, y1 - 6, 16, 3, 2.4, 62, M['steel'])
        box('basket_grip_%d' % i, px, y1 - 6, 12, 3.4, 3.6, 62, M['rubber'])
    # 炸炉上方的挂篮
    box('fryer_shelf', (x0 + x1) / 2, y0 + 6, x1 - x0, 16, 2.4, 74, M['steel_worn'])
    box('fryer_batter', (x0 + x1) / 2, y0 + 6, 22, 14, 8, 76, M['steel_dark'])


def build_prep():
    x0, x1 = 780.0, 900.0
    y0, y1 = 198.0, 246.0
    box('prep_body', (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, 42, 0, M['steel_worn'])
    box('prep_kick', (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) - 8, (y1 - y0) - 8, 8, 0, M['steel_dark'])
    box('prep_top', (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0 + 4, y1 - y0 + 4, 4, 42, M['steel_top'])
    # 台下两扇门 + 拉手
    for i, px in enumerate((x0 + 26, x0 + 94)):
        box('prep_door_%d' % i, px, y1 - 2, 56, 3, 30, 6, M['steel'])
        box('prep_handle_%d' % i, px, y1 + 1, 26, 2.6, 2.6, 32, M['steel_dark'])

    # 案板 + 备料：切片番茄、生菜、洋葱圈
    box('cutting_board', x0 + 40, (y0 + y1) / 2, 66, 40, 3, 46, M['wood_light'])
    for i in range(3):
        tube('tomato_slice_%d' % i, x0 + 24 + i * 11, (y0 + y1) / 2 - 4, 5.4, 2.2, 49, M['tomato'], 14)
    for i in range(3):
        tube('onion_ring_%d' % i, x0 + 26 + i * 10, (y0 + y1) / 2 + 10, 5.0, 1.8, 49, M['cream'], 14)
    sphere('lettuce_ball', x0 + 66, (y0 + y1) / 2 + 6, 8.5, 50, M['lettuce'], 16)
    # 不锈钢料盆
    for i, px in enumerate((x0 + 96, x0 + 112)):
        tube('pan_bin_%d' % i, px, (y0 + y1) / 2 + 2, 7.5, 9, 46, M['steel'], 18)
        tube('pan_bin_food_%d' % i, px, (y0 + y1) / 2 + 2, 6.6, 1.2, 54.4,
             M['tomato'] if i == 0 else M['lettuce'], 18)

    # 上方两层不锈钢货架：盘子、面包箱
    for s, zh in enumerate((78, 98)):
        box('shelf_%d' % s, (x0 + x1) / 2, y0 + 4, x1 - x0, 30, 2.6, zh, M['steel_worn'])
        box('shelf_lip_%d' % s, (x0 + x1) / 2, y0 - 11, x1 - x0, 2.2, 5, zh, M['steel'])
    for i in range(5):
        tube('shelf_plate_%d' % i, x0 + 12 + i * 15, y0 + 4, 7.0, 2.6, 80.6, M['cream'], 16)
    box('bun_tray', x0 + 100, y0 + 4, 44, 26, 3, 80.6, M['steel_dark'])
    for i in range(4):
        for j in range(2):
            sphere('tray_bun_%d_%d' % (i, j), x0 + 84 + i * 10.5, y0 - 2 + j * 9, 4.8, 86, M['bun'], 12)


def build_sink():
    x0, x1 = 906.0, 958.0
    y0, y1 = 198.0, 244.0
    box('sink_body', (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, 42, 0, M['steel_worn'])
    box('sink_top', (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0 + 2, y1 - y0 + 2, 3, 42, M['steel_top'])
    # 水槽内胆（深色，才看得出是个「盆」）
    box('sink_basin', (x0 + x1) / 2, (y0 + y1) / 2, 36, 32, 8, 38, M['steel_dark'])
    # 龙头：立管 + 横臂 + 出水口
    tube('faucet_stem', x0 + 6, y0 + 8, 2.2, 30, 45, M['steel'], 10)
    tube('faucet_arm', x0 + 12, y0 + 8, 1.8, 22, 74, M['steel'], 10, axis='X', length=20)
    tube('faucet_tip', x0 + 22, y0 + 8, 1.6, 8, 66, M['steel'], 8)
    # 沥水架
    box('drain_rack', x0 - 2, y1 - 6, x1 - x0, 14, 2, 45, M['steel_dark'])
    # 挂在墙上的抹布
    box('towel', x0 + 4, Y_FAR + 7.4, 16, 2, 18, 52, M['cream'])


# ---------------------------------------------------------------- 边角料：货架 / 箱子 / 地垫 / 票据

def build_bun_rack():
    x0, x1 = 504.0, 546.0
    y0, y1 = 192.0, 250.0
    # 四根立柱 + 四层托盘：不锈钢面包架
    for lx in (x0 + 3, x1 - 3):
        for ly in (y0 + 3, y1 - 3):
            box('rack_post_%d_%d' % (int(lx), int(ly)), lx, ly, 2.6, 2.6, 96, 0, M['steel'])
    for s in range(4):
        z = 14 + s * 26
        box('rack_tray_%d' % s, (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0 - 4, y1 - y0 - 6, 2.2, z, M['steel_dark'])
        for i in range(3):
            for j in range(2):
                sphere('rack_bun_%d_%d_%d' % (s, i, j),
                       x0 + 12 + i * 11, y0 + 14 + j * 18, 5.0, z + 6.6, M['bun'], 12)


def build_floor_props():
    # 灶前防疲劳地垫（橡胶，带孔的那种忽略孔，只要颜色对）
    box('floor_mat', 620, 236, 190, 26, 1.4, 0.9, M['rubber'])
    box('floor_mat_edge', 620, 236, 194, 30, 0.8, 0.6, M['steel_dark'])

    # 靠墙的备货木箱 + 里面的生菜
    box('crate_body', 918, 170, 40, 30, 26, 0, M['wood'])
    box('crate_rim', 918, 170, 43, 33, 3, 24, M['wood_dark'])
    for i in range(3):
        sphere('crate_lettuce_%d' % i, 908 + i * 10, 168, 6.2, 27, M['lettuce'], 12)
    box('crate2_body', 918, 170, 34, 24, 16, 26, M['wood_light'])

    # 垃圾桶
    tube('bin_body', 522, 246, 11, 34, 0, M['steel_dark'], 18)
    tube('bin_lid', 522, 246, 11.6, 2, 34, M['steel'], 18)

    # 工具不再挂成一条横杆（55° 视图里它会和票据杆合成一条横线，把后厨切成两半），
    # 改成靠墙的磁性刀架 + 一块立着的砧板，贴着台面边缘，不占空中
    box('knife_magnet', 812, Y_FAR + 7, 62, 2.2, 3.4, 118, M['steel_dark'])
    for i in range(4):
        kx = 792 + i * 14
        box('knife_blade_%d' % i, kx, Y_FAR + 7.6, 4.4, 1.0, 20, 96, M['steel_top'])
        box('knife_handle_%d' % i, kx, Y_FAR + 7.6, 5.2, 2.0, 12, 118, M['wood_dark'])


def build_tickets():
    # 传菜口上方的票据夹：一根横杆 + 几张单子
    # 原来 300 宽、高 92，正好横穿灶台与备餐台之间，把整间后厨切成两半。
    # 缩到传菜口正上方 150 宽、抬到 112，只当「出餐口的夹单杆」
    box('ticket_rail', 762, 250, 108, 2.2, 2.2, 104, M['steel_dark'])
    for i, px in enumerate((722, 752, 762, 795, 826)):
        h = 18 + (i % 3) * 4
        box('ticket_%d' % i, px, 249.4, 11, 1.2, h, 102 - h, M['paper'])
        box('ticket_clip_%d' % i, px, 249.4, 5.5, 2.2, 3.0, 102, M['steel'])


# ---------------------------------------------------------------- 合并

def merge_by_material():
    """201 个物体 = 201 次 draw call。按材质合并成十几个网格，
    顶点一个没少，但渲染开销和 glb 体积都降下来。"""
    groups = {}
    for ob in [o for o in bpy.data.objects if o.type == 'MESH']:
        key = ob.data.materials[0].name if ob.data.materials else 'none'
        groups.setdefault(key, []).append(ob)

    for key, obs in groups.items():
        bm = bmesh.new()
        for ob in obs:
            bm.from_mesh(ob.data)
        me = bpy.data.meshes.new('m_' + key)
        bm.to_mesh(me)
        bm.free()
        merged = bpy.data.objects.new('M_' + key, me)
        merged.data.materials.append(bpy.data.materials[key])
        bpy.context.collection.objects.link(merged)

    for ob in [o for o in bpy.data.objects if o.type == 'MESH']:
        if not ob.name.startswith('M_'):
            bpy.data.objects.remove(ob, do_unlink=True)


# ---------------------------------------------------------------- 主流程

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build_materials()

    build_shell()
    build_tiled_wall()
    build_pass()
    build_range()
    build_fryer()
    build_prep()
    build_sink()
    build_bun_rack()
    build_floor_props()
    build_tickets()

    merge_by_material()

    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models')
    out_dir = os.path.normpath(out_dir)
    os.makedirs(out_dir, exist_ok=True)
    out = os.path.join(out_dir, 'kitchen.glb')

    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format='GLB',
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
    tris = sum(len(o.data.loop_triangles) for o in bpy.data.objects if o.type == 'MESH')
    print('OBJECTS=%d  TRIS=%d  GLB=%d bytes' % (
        len([o for o in bpy.data.objects if o.type == 'MESH']), tris, os.path.getsize(out)))


main()
