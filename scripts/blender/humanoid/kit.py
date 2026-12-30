"""Blender로 부품 모델을 만드는 도구. 좌표는 게임과 같다: x 오른쪽, y 위, z 앞. 길이는 칸."""
import math, os, random
import bpy, bmesh
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
PI = math.pi
FWD = (PI / 2, 0, 0)   # y로 선 원기둥을 앞으로 눕힌다
AXLE = (0, 0, PI / 2)  # 옆으로 눕힌다
# 게임 재질과 같은 이름과 값. 색은 sRGB
MATERIALS = {
    'team': (0xd4d4d4, 1, 0.5, 0), 'team_glow': (0xffffff, 0, 1, 0xffffff), 'armor': (0x465e22, 1, 0.5, 0), 'panel': (0x6a7580, 1, 0.5, 0),
    'paint': (0x8ad010, 1, 0.5, 0), 'frame': (0x20281a, 1, 0.5, 0), 'steel': (0x3b444d, 1, 0.5, 0), 'visor': (0x9ff4ff, 0, 1, 0x35c8e0), 'amber': (0xffb066, 0, 1, 0xd9641e),
}
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def linear(hexa):
    c = [((hexa >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1,)


def material(name):
    m = bpy.data.materials.get(name)
    if m: return m
    color, metal, rough, glow = MATERIALS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True; m.diffuse_color = linear(color)
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = linear(color); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    b.inputs['Emission Color'].default_value = linear(glow); b.inputs['Emission Strength'].default_value = 1 if glow else 0
    return m


class Part:
    def __init__(self, name):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.name, self.parent, self.origin = name, None, Vector()

    def group(self, name, at):
        """따로 움직이는 묶음. 뒤이어 붙이는 조각의 좌표는 이 자리를 원점으로 적는다."""
        e = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(e)
        e.location = TO_BLENDER @ Vector(at); self.parent, self.origin = e, Vector(at)

    def _add(self, name, bm, mat, at, rot, bevel, panel, smooth):
        move = Matrix.Translation(Vector(at)) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=TO_BLENDER @ move, verts=bm.verts)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.parent = self.parent
        me.materials.append(material(mat)); me.materials.append(material('frame'))
        if bevel:
            m = o.modifiers.new('bevel', 'BEVEL'); m.width = bevel; m.segments = 1; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(28)
            self._apply(o)
        if panel: self._lines(o.data, panel)
        o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
        o.data.set_sharp_from_angle(angle=math.radians(smooth))
        return o

    @staticmethod
    def _apply(o):
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        o.modifiers.clear(); old, o.data = o.data, me; bpy.data.meshes.remove(old)

    @staticmethod
    def _lines(me, least):
        """넓은 면에 어두운 패널 선을 파 넣는다."""
        bm = bmesh.new(); bm.from_mesh(me)
        for f in [f for f in bm.faces if f.calc_area() > least and len(f.verts) <= 8]:
            t = math.sqrt(f.calc_area())
            bmesh.ops.inset_region(bm, faces=[f], thickness=t * 0.13, use_even_offset=True)
            ring = bmesh.ops.inset_region(bm, faces=[f], thickness=0.0035, depth=-0.002, use_even_offset=True)['faces']
            for r in ring: r.material_index = 1
        bm.to_mesh(me); bm.free()

    def loft(self, name, secs, mat, at=(0, 0, 0), rot=(0, 0, 0), axis='y', bevel=None, panel=0, cut=0.2, smooth=12):
        """단면을 이어 만든 덩어리. secs는 (축 위치, 폭, 깊이, x 치우침, 깊이 치우침). 모서리는 cut만큼 깎는다."""
        if bevel is None: bevel = 0.005 if mat in ('team', 'armor') else 0  # 안쪽 뼈대는 깎지 않아 가볍게 둔다
        bm, rings = bmesh.new(), []
        for s in secs:
            t, w, d, ox, od = (*s, 0, 0)[:5]
            c = min(w, d) * cut; a, b = w / 2, d / 2
            pts = [(a - c, -b), (a, -b + c), (a, b - c), (a - c, b), (-a + c, b), (-a, b - c), (-a, -b + c), (-a + c, -b)]
            rings.append([bm.verts.new((x + ox, t, z + od) if axis == 'y' else (x + ox, z + od, t)) for x, z in pts])
        for lo, hi in zip(rings, rings[1:]):
            for i in range(8): bm.faces.new((lo[i], lo[(i + 1) % 8], hi[(i + 1) % 8], hi[i]))
        bm.faces.new(rings[0]); bm.faces.new(rings[-1])
        return self._add(name, bm, mat, at, rot, bevel, panel, smooth)

    def box(self, name, size, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.004):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        return self._add(name, bm, mat, at, rot, bevel, 0, 12)

    def cyl(self, name, r1, r2, h, mat, at=(0, 0, 0), rot=(0, 0, 0), n=12, bevel=0):
        """r1은 아래, r2는 위 반지름"""
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r1, radius2=r2, depth=h)
        bmesh.ops.transform(bm, matrix=Matrix.Rotation(-PI / 2, 4, 'X'), verts=bm.verts)
        return self._add(name, bm, mat, at, rot, bevel, 0, 40)

    def ball(self, name, r, mat, at):
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r)
        return self._add(name, bm, mat, at, (0, 0, 0), 0, 0, 60)

    def tube(self, name, pts, r, mat, n=6):
        """점을 잇는 부드러운 선"""
        cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = max(0, n // 4 - 1); cu.resolution_u = 2
        sp = cu.splines.new('NURBS'); sp.points.add(len(pts) - 1); sp.use_endpoint_u = True; sp.order_u = min(4, len(pts))
        for p, q in zip(sp.points, pts): p.co = (*q, 1)
        o = bpy.data.objects.new(name, cu); bpy.context.collection.objects.link(o); bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bm = bmesh.new(); bm.from_mesh(me); bpy.data.objects.remove(o); bpy.data.curves.remove(cu); bpy.data.meshes.remove(me)
        return self._add(name, bm, mat, (0, 0, 0), (0, 0, 0), 0, 0, 60)

    def shade(self, rays=40, far=0.22, dark=0.38):
        """틈새 그림자를 정점 색으로 굽는다. 빛나는 재질은 그대로 둔다."""
        bpy.context.view_layer.update()
        meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']; verts, faces = [], []
        for o in meshes:
            k = len(verts); verts += [o.matrix_world @ v.co for v in o.data.vertices]; faces += [[k + i for i in p.vertices] for p in o.data.polygons]
        tree, rng = BVHTree.FromPolygons(verts, faces), random.Random(1)
        dirs = []
        while len(dirs) < rays:
            d = Vector([rng.uniform(-1, 1) for _ in range(3)])
            if 0.1 < d.length < 1: dirs.append(d.normalized())
        for o in meshes:
            me = o.data; col = me.color_attributes.new('Color', 'BYTE_COLOR', 'CORNER'); me.color_attributes.active_color = col; seen = {}
            if me.materials[0].name in ('team_glow', 'visor', 'amber'):
                for c in col.data: c.color = (1, 1, 1, 1)
                continue
            for p in me.polygons:
                n = p.normal
                for li in p.loop_indices:
                    vi = me.loops[li].vertex_index; key = (vi, tuple(round(x, 1) for x in n))
                    if key not in seen:
                        at = o.matrix_world @ (me.vertices[vi].co.lerp(p.center, 0.12)) + n * 0.002; lost = total = 0
                        for d in dirs:
                            d = d if d.dot(n) > 0 else -d; w = d.dot(n); total += w; hit = tree.ray_cast(at, d, far)
                            if hit[0] is not None: lost += w * (1 - hit[3] / far * 0.7)
                        seen[key] = 1 - (1 - dark) * min(1, lost / total * 1.35)
                    v = seen[key]; col.data[li].color = (v, v, v, 1)

    def save(self):
        self.shade()
        for o in bpy.context.scene.objects:
            if o.type == 'MESH':
                used = {p.material_index for p in o.data.polygons}
                if 1 not in used: o.data.materials.pop(index=1)
        blend = os.path.join(ROOT, 'blender', f'{self.name}.blend'); os.makedirs(os.path.dirname(blend), exist_ok=True)
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
        export(self.name)


def export(name):
    """열려 있는 장면을 게임 모델로 내보낸다."""
    out = os.path.join(ROOT, 'src', 'models', f'{name}.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True, export_animations=False, export_texcoords=False,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_cameras=False, export_lights=False)
    dep = bpy.context.evaluated_depsgraph_get()
    tris = sum(len(p.vertices) - 2 for o in bpy.context.scene.objects if o.type == 'MESH' for p in o.evaluated_get(dep).data.polygons)
    print(f'{name}: 삼각형 {tris}, {os.path.getsize(out) // 1024}KB')
