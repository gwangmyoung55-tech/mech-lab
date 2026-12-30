"""부품을 만드는 도구. 좌표는 게임과 같다: x 오른쪽, y 위, z 앞. 모서리를 깎고 패널 선을 파고, 구석의 그늘을 정점 색으로 굽는다."""
import math
from contextlib import contextmanager
from pathlib import Path
import bpy  # bpy가 먼저여야 bmesh를 찾는다
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = Path(__file__).resolve().parents[2] / 'src/models'
# 이름: (색, 금속, 거칠기, 발광). 금속은 거칠기가 같아야 게임이 한 번에 그린다
MATS = {
    'team': (0xd0d0d0, 1, .5, 0), 'team_glow': (0xffffff, 0, 1, 0xffffff), 'armor': (0x56616c, 1, .5, 0), 'dark': (0x2b323a, 1, .5, 0),
    'frame': (0x15191d, 1, .5, 0), 'steel': (0x7b8791, 1, .5, 0), 'shell': (0xe4e7ea, 1, .5, 0), 'gold': (0xe2ab3c, 1, .5, 0),
    'paint': (0xffffff, 1, .5, 0), 'trim': (0xffffff, 1, .5, 0), 'spark': (0xffffff, 0, 1, 0xffffff),  # 무기마다 다른 고유색(COLORS)
    'visor': (0x9ff4ff, 0, 1, 0x35c8e0), 'amber': (0xffb066, 0, 1, 0xd9641e), 'lime': (0xc8ffd8, 0, 1, 0x35b868),
}
NAMES = list(MATS)
# 성질이 같은 무기는 같은 색을 쓴다: (칠, 포인트, 빛 바탕, 빛)
FAMILY = {
    'strike': (0xf5a300, 0x17191c, 0xffc040, 0xff9000), 'shadow': (0x5714c4, 0xa64dff, 0xe09cff, 0xa828ff), 'fire': (0xf03c00, 0x741400, 0xffa030, 0xff5000),
    'frost': (0x00b39c, 0x044f4a, 0x80fff0, 0x00d8c0), 'gunner': (0xc8801c, 0x435a10, 0xffd860, 0xe09a00), 'hunter': (0x74cc00, 0x1d4f0c, 0xd0ff60, 0x80e800),
}
COLORS = {}
SWAP = {}
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
linear = lambda c: c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
rgb = lambda h: [linear((h >> s & 255) / 255) for s in (16, 8, 0)]

EDGE = .035  # 이보다 짧은 모서리는 깎지 않는다

def materials(id=''):
    out = []; c = FAMILY.get(COLORS.get(id)); own = {'paint': (c[0], 1, .5, 0), 'trim': (c[1], 1, .5, 0), 'spark': (c[2], 0, 1, c[3])} if c else {}
    for name, (color, metal, rough, glow) in {**MATS, **own}.items():
        m = bpy.data.materials.new(name); m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = (*rgb(color), 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
        if glow: b.inputs['Emission Color'].default_value = (*rgb(glow), 1); b.inputs['Emission Strength'].default_value = 1
        out.append(m)
    return out

class Part:
    halves = None  # (z, 앞 이름, 뒤 이름): 그 자리에서 앞뒤 두 조각으로 자른다
    big = 1  # 건물처럼 큰 모델은 패널 선과 그늘을 이만큼 키운다
    def __init__(self, id):
        self.id, self.pieces, self.pivot, self.piece, self.m, self.solids = id, {'': bmesh.new()}, {'': Vector()}, '', Matrix(), []
    @contextmanager
    def frame(self, at=(0, 0, 0), rot=(0, 0, 0), k=1):
        old = self.m; x, y, z = rot
        self.m = old @ Matrix.Translation(at) @ Matrix.Rotation(x, 4, 'X') @ Matrix.Rotation(y, 4, 'Y') @ Matrix.Rotation(z, 4, 'Z') @ Matrix.Scale(k, 4)
        yield; self.m = old
    @contextmanager
    def group(self, name, at):
        """게임에서 따로 움직이는 조각"""
        self.pieces[name] = bmesh.new(); self.pivot[name] = Vector(at); self.piece = name
        with self.frame(at): yield
        self.piece = ''
    def _put(self, bm, mat, bevel, panel):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.dissolve_limit(bm, angle_limit=.02, verts=bm.verts, edges=bm.edges)
        if bevel > .003:  # 더 얇은 깎임은 게임에서 보이지 않는다
            bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > .45 and e.calc_length() > EDGE], offset=bevel, segments=1, profile=.6, affect='EDGES', clamp_overlap=True)
        idx = NAMES.index(SWAP.get(self.id, {}).get(mat, mat))
        for f in bm.faces: f.material_index = idx; f.smooth = True
        if panel:  # 넓은 면에 패널 선을 판다
            for f in [f for f in bm.faces if f.calc_area() > panel]:
                if not f.is_valid: continue
                bmesh.ops.inset_individual(bm, faces=[f], thickness=.011 * self.big, use_even_offset=True)
                ring = bmesh.ops.inset_individual(bm, faces=[f], thickness=.0035 * self.big, depth=-.003 * self.big, use_even_offset=True)['faces']
                for r in ring: r.material_index = NAMES.index('frame'); r.smooth = False
        bm.transform(self.m)
        if self.m.determinant() < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
        if self.halves and not self.piece:
            z, *names = self.halves
            for k, name in zip((1, -1), names):
                half = bm.copy(); got = bmesh.ops.bisect_plane(half, geom=[*half.verts, *half.edges, *half.faces], plane_co=(0, 0, z), plane_no=(0, 0, k), clear_inner=True)
                bmesh.ops.holes_fill(half, edges=[e for e in got['geom_cut'] if isinstance(e, bmesh.types.BMEdge) and e.is_valid])
                if half.faces: self._add(half, name)
            bm.free()
        else: self._add(bm, self.piece)
    def _add(self, bm, piece):
        if piece not in self.pieces: self.pieces[piece] = bmesh.new(); self.pivot[piece] = Vector()
        bm.normal_update(); planes = [(f.normal.copy(), f.normal.dot(f.verts[0].co)) for f in bm.faces]; vs = [v.co.copy() for v in bm.verts]
        if all(e.is_manifold for e in bm.edges) and all(n.dot(v) < d + 1e-4 for n, d in planes for v in vs): self.solids.append((piece, planes))
        me = bpy.data.meshes.new('t'); bm.to_mesh(me); self.pieces[piece].from_mesh(me); bpy.data.meshes.remove(me); bm.free()
    def hull(self, pts, mat, s=0, bevel=.004, panel=0):
        """점을 감싼 각진 덩어리. s=0이면 좌우 대칭, 아니면 그쪽에만"""
        bm = bmesh.new()
        for x, y, z in pts:
            for k in ([s] if s else ([1, -1] if x else [1])): bm.verts.new((x * k, y, z))
        got = bmesh.ops.convex_hull(bm, input=bm.verts)
        bmesh.ops.delete(bm, geom=[v for v in {*got['geom_interior'], *got['geom_unused']} if isinstance(v, bmesh.types.BMVert)], context='VERTS')
        self._put(bm, mat, bevel, panel)
    def slab(self, axis, pts, w, mat, at=(0, 0, 0), taper=0, bevel=.004, panel=0):
        """단면을 두께 w로 세운 판. axis x: [z, y], y: [x, z], z: [x, y]. taper만큼 양쪽 면이 좁아진다"""
        cx, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts); bm = bmesh.new(); rows = []
        for t, k in ([(-w / 2, 1 - taper), (0, 1), (w / 2, 1 - taper)] if taper else [(-w / 2, 1), (w / 2, 1)]):
            row = []
            for a, b in pts:
                a, b = cx + (a - cx) * k, cy + (b - cy) * k
                row.append(bm.verts.new({'x': (t, b, a), 'y': (a, t, b), 'z': (a, b, t)}[axis]))
            rows.append(row)
        for r1, r2 in zip(rows, rows[1:]):
            for i in range(len(pts)): j = (i + 1) % len(pts); bm.faces.new((r1[i], r1[j], r2[j], r2[i]))
        bm.faces.new(rows[0]); bm.faces.new(rows[-1])
        with self.frame(at): self._put(bm, mat, bevel, panel)
    def box(self, w, h, d, mat, at, rot=(0, 0, 0), bevel=.003):
        with self.frame(at, rot): self.slab('x', [(-d / 2, -h / 2), (d / 2, -h / 2), (d / 2, h / 2), (-d / 2, h / 2)], w, mat, bevel=min(bevel, min(w, h, d) * .3))
    def cyl(self, r1, r2, h, mat, at, axis='y', n=12, tilt=(0, 0, 0)):
        rot = {'y': (0, 0, 0), 'x': (0, 0, -math.pi / 2), 'z': (math.pi / 2, 0, 0)}[axis]
        with self.frame(at, tilt), self.frame((0, 0, 0), rot):
            bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r1, radius2=max(r2, 1e-4), depth=h, matrix=Matrix.Rotation(-math.pi / 2, 4, 'X'))
            self._put(bm, mat, 0, 0)
    def bar(self, a, b, mat='shell', t=.01):
        a, b = Vector(a), Vector(b); d = b - a; q = Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4(); old = self.m
        self.m = old @ Matrix.Translation((a + b) / 2) @ q; self.box(t, t, d.length + t * .5, mat, (0, 0, 0), bevel=0); self.m = old
    def save(self, mats):
        meshes = {}
        for name, bm in self.pieces.items():
            # 볼록한 덩어리 하나에 통째로 파묻힌 면은 보이지 않으니 뺀다
            solids = [planes for piece, planes in self.solids if piece == name]
            buried = [f for f in bm.faces if any(all(n.dot(v.co) < d - 2e-4 for n, d in planes for v in f.verts) for planes in solids)]
            bmesh.ops.delete(bm, geom=buried, context='FACES')
            bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4]); me = bpy.data.meshes.new(name or self.id); bm.to_mesh(me); meshes[name] = me
        # 구석의 그늘: 꼭짓점마다 바깥으로 쏘아 막힌 만큼 어둡게 한다
        verts, polys = [], []
        for me in meshes.values(): n = len(verts); verts += [v.co.copy() for v in me.vertices]; polys += [[n + i for i in p.vertices] for p in me.polygons]
        tree = BVHTree.FromPolygons(verts, polys)
        rays = [Vector((math.sqrt(1 - ((i + .5) / 28) ** 2) * math.cos(i * 2.39996), math.sqrt(1 - ((i + .5) / 28) ** 2) * math.sin(i * 2.39996), (i + .5) / 28)) for i in range(28)]
        tris, root = 0, bpy.data.objects.new(self.id, None); bpy.context.collection.objects.link(root)
        for name, me in meshes.items():
            for m in mats: me.materials.append(m)
            col = me.color_attributes.new('shade', 'FLOAT_COLOR', 'CORNER'); known = {}
            for p in me.polygons:
                lit = MATS[NAMES[p.material_index]][3]; tris += len(p.vertices) - 2; q = Vector((0, 0, 1)).rotation_difference(p.normal)
                for li in p.loop_indices:
                    v = me.loops[li].vertex_index; key = (v, tuple(round(x, 1) for x in p.normal))
                    if key not in known:
                        o = me.vertices[v].co.lerp(p.center, .08) + p.normal * .003; w = hit = 0
                        for r in rays:
                            d = tree.ray_cast(o, q @ r, .16 * self.big)[3]; w += r.z; hit += r.z * (1 - d / (.16 * self.big)) if d is not None else 0
                        known[key] = 1 - .72 * hit / w
                    k = 1 if lit else known[key]; col.data[li].color = (k, k, k, 1)
            me.color_attributes.active_color = col
            me.transform(TO_BLENDER @ Matrix.Translation(-self.pivot[name]))
            ob = bpy.data.objects.new(name or 'fixed', me); bpy.context.collection.objects.link(ob); ob.parent = root; ob.location = TO_BLENDER @ self.pivot[name]
            wn = ob.modifiers.new('wn', 'WEIGHTED_NORMAL'); wn.keep_sharp = True; wn.weight = 100
            me.set_sharp_from_angle(angle=math.radians(50))
        path = OUT / f'{self.id}.glb'
        bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_apply=True, export_yup=True, export_texcoords=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False)
        print(self.id, 'triangles', tris, 'bytes', path.stat().st_size)

both = (1, -1)
PARTS = {}
part = lambda f: PARTS.setdefault(f.__name__, f)

# ── 함께 쓰는 조각
def thruster(p, at, r, tilt=(0, 0, 0)):
    with p.frame(at, tilt): p.cyl(r * 1.35, r * .8, r * 2.4, 'steel', (0, 0, 0)); p.cyl(r * 1.05, r * 1.05, .006, 'team_glow', (0, -r * 1.2, 0))
def louvre(p, at, w, h, n=4, rot=(0, 0, 0)):
    with p.frame(at, rot):
        p.box(w, h, .012, 'frame', (0, 0, 0), bevel=0)
        for i in range(n): p.box(w * .9, h / n * .5, .012, 'steel', (0, ((i + .5) / n - .5) * h, .007), (.5, 0, 0), bevel=0)
