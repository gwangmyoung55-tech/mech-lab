"""블렌더로 부품 모델을 만든다. 사용: python scripts/blender/mechs.py sentry porter (pip install bpy가 필요하다)
좌표는 게임과 같다: x 오른쪽, y 위, z 앞. 모서리를 깎고 패널 선을 파고, 구석의 그늘을 정점 색으로 굽는다."""
import math, sys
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
    'canopy': (0x3f9cc4, 0, 1, 0x0c4a66), 'visor': (0x9ff4ff, 0, 1, 0x35c8e0), 'amber': (0xffb066, 0, 1, 0xd9641e), 'lime': (0xc8ffd8, 0, 1, 0x35b868),
}
NAMES = list(MATS)
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
linear = lambda c: c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
rgb = lambda h: [linear((h >> s & 255) / 255) for s in (16, 8, 0)]

def materials():
    out = []
    for name, (color, metal, rough, glow) in MATS.items():
        m = bpy.data.materials.new(name); m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = (*rgb(color), 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
        if glow: b.inputs['Emission Color'].default_value = (*rgb(glow), 1); b.inputs['Emission Strength'].default_value = 1
        out.append(m)
    return out

class Part:
    def __init__(self, id):
        self.id, self.pieces, self.pivot, self.piece, self.m = id, {'': bmesh.new()}, {'': Vector()}, '', Matrix()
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
        if bevel:
            bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > .3], offset=bevel, segments=1, profile=.6, affect='EDGES', clamp_overlap=True)
        idx = NAMES.index(mat)
        for f in bm.faces: f.material_index = idx; f.smooth = True
        if panel:  # 넓은 면에 패널 선을 판다
            for f in [f for f in bm.faces if f.calc_area() > panel]:
                if not f.is_valid: continue
                bmesh.ops.inset_individual(bm, faces=[f], thickness=.011, use_even_offset=True)
                ring = bmesh.ops.inset_individual(bm, faces=[f], thickness=.0035, depth=-.003, use_even_offset=True)['faces']
                for r in ring: r.material_index = NAMES.index('frame'); r.smooth = False
        bm.transform(self.m)
        if self.m.determinant() < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
        me = bpy.data.meshes.new('t'); bm.to_mesh(me); self.pieces[self.piece].from_mesh(me); bpy.data.meshes.remove(me); bm.free()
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
    def glass(self, pts, edges, frame='shell', t=.01, s=0):
        """유리 조종실. 안은 비치지 않는다. edges는 창틀을 놓을 점 번호 짝"""
        self.hull(pts, 'canopy', s, bevel=0)
        for i, j in edges:
            for k in ([s] if s else [1, -1]): self.bar([pts[i][0] * k, *pts[i][1:]], [pts[j][0] * k, *pts[j][1:]], frame, t)

    def save(self, mats):
        meshes = {}
        for name, bm in self.pieces.items():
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
                            d = tree.ray_cast(o, q @ r, .16)[3]; w += r.z; hit += r.z * (1 - d / .16) if d is not None else 0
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

# ── 팔형: 사람형 기체
def sentry_head(p):
    p.cyl(.05, .04, .08, 'frame', (0, 0, 0))
    p.hull([(.045, .03, 0), (.052, .13, 0), (.047, .13, .085), (.028, .04, .085)], 'frame', bevel=0)
    p.hull([(.046, .05, -.09), (.07, .115, -.115), (.034, .19, -.09), (.03, .202, .02), (.07, .145, .055), (.072, .1, .03), (.055, .05, -.02)], 'shell')
    p.hull([(.034, .076, .088), (0, .086, .122), (.008, .018, .112), (.032, .02, .05), (.048, .07, .04)], 'shell', bevel=.002)
    for y in (.052, .036): p.box(.03, .005, .01, 'frame', (0, y, .114), bevel=0)
    p.hull([(.011, .024, .112), (0, -.018, .114), (.018, -.002, .05), (.024, .022, .05)], 'team', bevel=.002)
    p.hull([(.074, .142, .045), (.07, .122, .066), (0, .112, .136), (0, .142, .122), (.04, .172, .05)], 'shell', bevel=.003)
    for s in both:
        p.hull([(.05, .125, .05), (.09, .118, -.035), (.066, -.024, .05), (.048, .012, .082), (.08, .05, -.02)], 'armor', s, .003)
        p.hull([(.01, .084, .096), (.01, .1, .1), (.058, .116, .084), (.054, .1, .084), (.03, .095, .07)], 'visor', s, 0)
        p.hull([(.006, .136, .128), (.012, .166, .112), (.03, .162, .104), (.165, .3, .02), (.02, .15, .1)], 'gold', s, .0015)  # 큰 뿔
        p.hull([(.02, .142, .115), (.03, .15, .1), (.12, .19, .02), (.03, .14, .1)], 'gold', s, 0)  # 작은 뿔
        p.hull([(.07, .13, -.02), (.076, .09, -.05), (.082, .12, -.05), (.1, .21, -.17)], 'team', s, .0015)  # 귀 날
    p.slab('x', [(.1, .155), (.075, .215), (-.16, .285), (-.09, .19)], .02, 'team', taper=.12, bevel=.002)
    p.hull([(.012, .142, .132), (0, .165, .124), (0, .122, .142)], 'canopy', bevel=0)

@part
def sentry(p):
    p.cyl(.07, .065, .14, 'frame', (0, .06, 0))
    for y in (.03, .08): p.hull([(.055, y - .022, .085), (.075, y - .02, .02), (.06, y + .022, .085), (.08, y + .022, .02), (0, y - .02, .1), (0, y + .02, .1)], 'dark', bevel=.003)
    # 가슴: 어두운 뼈대 위에 뾰족한 가슴판
    p.hull([(.085, .11, .08), (.085, .11, -.08), (.165, .3, .09), (.17, .3, -.1), (.15, .41, .03), (.14, .415, -.09)], 'armor', bevel=.006, panel=.012)
    for s in both:
        p.hull([(.055, .425, .05), (.185, .43, .0), (.195, .35, .1), (.075, .325, .2), (.062, .385, .165), (.16, .27, .115), (.08, .28, .15)], 'team', s, .004, .006)
        p.hull([(.08, .3, .155), (.15, .262, .115), (.1, .15, .1), (.07, .17, .12)], 'shell', s, .003)
        louvre(p, (s * .137, .345, .152), .05, .032, 3, (-.35, s * .45, 0))
        p.bar((s * .06, .425, .06), (s * .012, .372, .19), 'gold', .012)
        # 어깨: 바깥으로 치솟은 칼날
        p.box(.15, .085, .1, 'dark', (s * .2, .36, -.005), bevel=.008)
        p.hull([(.205, .43, -.09), (.205, .44, .08), (.3, .475, 0), (.43, .53, -.12), (.385, .43, .09), (.385, .34, .07), (.38, .34, -.1), (.24, .33, .085), (.24, .33, -.09)], 'team', s, .005, .007)
        p.hull([(.235, .335, .092), (.235, .335, -.095), (.388, .345, .076), (.388, .345, -.105), (.25, .295, .07), (.25, .295, -.08), (.38, .27, 0)], 'shell', s, .003)
        p.box(.05, .012, .012, 'team_glow', (s * .31, .4, .093), (0, 0, s * .1), 0)
    # 가슴 조종실: 앞으로 튀어나온 유리와 계기 불빛
    p.hull([(.07, .36, .1), (.06, .17, .1), (.062, .35, .165), (.05, .175, .142)], 'frame', bevel=.003)
    p.glass([(.052, .345, .16), (.042, .2, .142), (0, .325, .222), (0, .225, .205)], [(0, 1), (0, 2), (1, 3), (2, 3)], 'gold', .009)
    p.hull([(.05, .196, .135), (.036, .145, .118), (0, .212, .206), (0, .15, .16)], 'shell', bevel=.003)
    for x, m in ((-.02, 'lime'), (0, 'amber'), (.02, 'lime')): p.box(.01, .008, .008, m, (x, .19, .187 - abs(x) * .9), (.6, 0, 0), 0)
    # 등 조종석과 날개
    p.hull([(.075, .3, -.08), (.09, .4, -.08), (.05, .455, -.12), (.085, .38, -.3), (.07, .3, -.31), (.045, .425, -.29), (.05, .33, -.36)], 'armor', bevel=.006, panel=.008)
    p.hull([(.022, .455, -.1), (.022, .468, -.13), (.018, .43, -.3), (.016, .345, -.372), (.018, .34, -.35)], 'gold', bevel=.002)
    p.glass([(.03, .452, -.16), (.05, .425, -.17), (.026, .44, -.255), (.044, .415, -.262)], [(0, 1), (2, 3)], 'frame', .006)
    for s in both:
        p.box(.02, .05, .01, 'amber', (s * .045, .355, -.345), (-.2, 0, 0), 0)
        thruster(p, (s * .055, .265, -.2), .026, (.5, 0, 0))
        p.hull([(.07, .4, -.17), (.07, .31, -.2), (.085, .37, -.27), (.3, .6, -.37), (.32, .56, -.4), (.26, .47, -.35), (.1, .36, -.18)], 'team', s, .003)
        p.hull([(.08, .32, -.2), (.09, .28, -.25), (.095, .33, -.24), (.23, .33, -.38), (.22, .3, -.37), (.1, .29, -.2)], 'shell', s, .002)
    p.hull([(.075, .4, .06), (.08, .4, -.08), (.05, .455, -.07), (.045, .43, .055)], 'dark', bevel=.005)
    with p.frame((0, .425, .02), k=1.14): sentry_head(p)

@part
def rapid(p):
    # 위팔
    p.cyl(.045, .045, .1, 'frame', (.05, 0, 0), 'x'); p.box(.065, .16, .075, 'frame', (.09, -.09, -.01))
    p.hull([(.045, -.03, .05), (.135, -.03, .05), (.05, -.13, .045), (.13, -.13, .045), (.045, -.03, -.065), (.135, -.03, -.065), (.05, -.13, -.06), (.13, -.13, -.06)], 'armor', 1, .005)
    p.cyl(.042, .042, .11, 'steel', (.09, -.17, -.015), 'x')
    with p.group('gun', (.1, -.16, 0)), p.frame((-.01, -.02, 0), k=1.22):
        p.hull([(-.05, -.045, -.05), (.05, -.045, -.05), (-.055, .05, -.05), (.055, .05, -.05), (-.05, -.05, .17), (.05, -.05, .17), (-.045, .05, .18), (.045, .05, .18), (.05, .07, .04), (-.05, .07, .04)], 'armor', 1, .006, .008)
        p.hull([(.05, -.005, -.06), (.07, .0, -.03), (.058, .07, -.16), (.05, .07, .05), (.072, .05, .04), (.055, .035, .185), (.052, .0, .15)], 'team', 1, .003)  # 팔꿈치 칼날
        p.cyl(.03, .03, .04, 'frame', (0, 0, .19), 'z'); p.box(.07, .07, .075, 'dark', (0, 0, .235), bevel=.012)
        with p.frame((.01, .02, 0)):
            p.box(.03, .09, .04, 'frame', (0, -.005, .24))
            p.slab('x', [(.07, .045), (.08, .095), (.36, .1), (.42, .065), (.41, .02), (.2, .022)], .062, 'dark', (0, -.01, 0), .15)
            p.slab('x', [(.1, .078), (.15, .118), (.31, .116), (.4, .07), (.3, .075)], .074, 'team', (0, -.005, 0), .1, .003)
            p.slab('x', [(.29, .03), (.35, .03), (.325, -.105), (.265, -.08)], .042, 'armor', taper=.12)
            p.box(.024, .026, .08, 'frame', (0, .126, .23)); p.box(.016, .016, .006, 'visor', (0, .128, .272), bevel=0)
            p.slab('x', [(.38, .012), (.38, .078), (.5, .068), (.52, .045), (.5, .022)], .05, 'shell', taper=.15, bevel=.003); p.box(.056, .01, .08, 'team_glow', (0, .045, .44), bevel=0)
            p.cyl(.017, .015, .13, 'steel', (0, .045, .55), 'z', 8); p.cyl(.026, .026, .045, 'frame', (0, .045, .6), 'z', 8)
            p.slab('x', [(.4, .012), (.44, -.03), (.6, .004), (.46, .014)], .012, 'shell', bevel=.002)  # 총검

# ── 어깨형: 솟은 어깨 사이의 전투기 조종실
@part
def porter(p):
    p.cyl(.1, .09, .14, 'frame', (0, .05, 0))
    for y in (.03, .08): p.hull([(.1, y - .022, .11), (.13, y - .02, .0), (.105, y + .022, .115), (.135, y + .022, .0)], 'dark', bevel=.004)
    p.hull([(.13, .1, .11), (.13, .1, -.15), (.25, .24, .12), (.26, .24, -.2), (.2, .4, .0), (.21, .42, -.18)], 'armor', bevel=.008, panel=.014)
    for s in both:
        # 어깨: 앞뒤로 뾰족하고 바깥 위로 칼날이 선다
        p.hull([(.24, .22, .05), (.24, .2, -.1), (.25, .5, .1), (.25, .54, -.16), (.38, .54, .06), (.4, .53, -.16), (.39, .4, .21), (.27, .38, .2), (.39, .24, .08), (.38, .22, -.12), (.41, .42, -.25), (.26, .42, -.25)], 'team', s, .008, .012)
        p.hull([(.25, .515, .1), (.39, .515, .08), (.255, .558, .06), (.385, .558, .04), (.25, .53, -.17), (.4, .53, -.17), (.26, .558, -.13), (.385, .558, -.13)], 'dark', s, .004)
        p.hull([(.275, .42, .185), (.275, .29, .16), (.33, .35, .27), (.385, .41, .19), (.38, .29, .13)], 'shell', s, .004)
        p.hull([(.4, .5, -.05), (.4, .4, -.02), (.41, .42, -.18), (.47, .62, -.3), (.48, .58, -.32), (.405, .5, -.2)], 'team', s, .003)
        p.hull([(.4, .37, 0), (.4, .3, 0), (.405, .33, -.12), (.45, .4, -.25), (.445, .37, -.25), (.4, .37, -.14)], 'shell', s, .002)
        p.box(.06, .012, .012, 'team_glow', (s * .33, .47, .152), (-.75, 0, 0), 0)
        p.cyl(.022, .022, .2, 'steel', (s * .2, .17, .08), tilt=(.2, 0, -s * .7))
        p.hull([(.13, .28, .13), (.13, .17, .12), (.2, .31, .14), (.21, .2, .1), (.15, .24, .2)], 'dark', s, .003); louvre(p, (s * .175, .245, .158), .05, .07, 4, (-.1, s * .5, 0))
    # 긴 뱃머리와 큰 유리
    p.hull([(.14, .32, -.02), (.12, .2, 0), (.06, .19, .28), (.095, .32, .3), (0, .25, .48), (0, .285, .47), (.03, .2, .36)], 'shell', bevel=.005)
    p.hull([(.1, .327, .29), (.098, .3, .3), (0, .292, .482), (0, .262, .486), (.05, .27, .4)], 'team', bevel=.002)
    p.glass([(.125, .335, -.02), (.09, .322, .29), (0, .3, .43), (.075, .47, .02), (.055, .445, .17), (0, .425, .235), (.085, .48, -.05), (.13, .34, -.05), (0, .49, .02), (.108, .33, .13)],
            [(7, 0), (0, 1), (1, 2), (6, 3), (3, 4), (4, 5), (5, 2), (4, 1), (3, 0)], 'gold', .011)
    p.bar((-.075, .472, .02), (.075, .472, .02), 'gold', .011); p.bar((-.055, .447, .17), (.055, .447, .17), 'gold', .011)
    for i in range(-3, 4): p.box(.013, .01, .01, ('amber', 'lime')[i % 2], (i * .026, .312, .385 - abs(i) * .034), bevel=0)
    p.hull([(.09, .34, -.04), (.088, .485, -.04), (.06, .505, -.07), (.1, .42, -.2), (.1, .33, -.2)], 'shell', bevel=.005)
    p.hull([(.025, .5, -.05), (.02, .53, -.12), (.012, .6, -.26), (.02, .43, -.2)], 'team', bevel=.002)  # 등지느러미
    for s in both:
        p.box(.034, .016, .02, 'visor', (s * .055, .235, .335), (0, s * .5, 0), 0)
        p.box(.045, .01, .035, 'gold', (s * .12, .215, .16), bevel=0); p.bar((s * .145, .36, .1), (s * .15, .36, -.0), 'frame', .008)
        p.hull([(.095, .325, .24), (.13, .33, .02), (.18, .3, .0), (.24, .285, .06), (.13, .3, .2)], 'team', s, .002)  # 앞날개
    p.hull([(.14, .42, -.16), (.15, .13, -.14), (.13, .38, -.3), (.12, .24, -.335), (.12, .14, -.26)], 'dark', bevel=.008)
    louvre(p, (0, .305, -.325), .17, .08, 5, (.3, math.pi, 0))
    for s in both: thruster(p, (s * .11, .42, -.25), .036, (math.pi - .6, 0, 0)); p.box(.02, .06, .012, 'amber', (s * .12, .3, -.322), (.25, 0, 0), 0)

# ── 탑형: 포탑 아래의 관제실
@part
def watchtower(p):
    p.cyl(.15, .12, .05, 'frame', (0, .02, 0)); p.cyl(.132, .132, .012, 'team_glow', (0, .052, 0))
    p.hull([(.09, .05, .0), (.1, .05, -.14), (.1, .44, .0), (.11, .44, -.16)], 'frame', bevel=.004)
    # 관제실: 뱃머리처럼 꺾인 바닥과 큰 유리
    p.hull([(.08, .06, .1), (.09, .06, -.05), (.13, .17, .13), (.14, .17, -.05), (0, .165, .27), (0, .08, .16)], 'dark', bevel=.005)
    p.hull([(.133, .162, .134), (.143, .162, -.05), (0, .157, .278), (.137, .185, .137), (.147, .185, -.05), (0, .18, .284)], 'shell', bevel=.003)
    p.glass([(.142, .186, -.04), (.13, .186, .135), (0, .181, .272), (.172, .352, -.04), (.165, .352, .165), (0, .347, .345), (.136, .186, .045), (.168, .352, .06), (.065, .184, .204), (.083, .35, .255)],
            [(0, 3), (1, 4), (6, 7), (8, 9), (0, 1), (1, 2)], 'shell', .011)
    p.bar((0, .181, .274), (0, .347, .347), 'gold', .013)
    for i in range(-4, 5): p.box(.014, .011, .01, ('amber', 'lime', 'amber')[i % 3], (i * .027, .172, .283 - abs(i) * .029), bevel=0)
    # 지붕: 챙처럼 뾰족하게 나온다
    p.hull([(.18, .35, -.08), (.178, .352, .165), (0, .347, .39), (.17, .39, -.08), (.15, .392, .14), (0, .385, .33)], 'team', bevel=.005)
    p.hull([(.012, .388, .32), (.02, .398, .2), (0, .36, .412), (0, .385, .37), (.02, .39, .1)], 'gold', bevel=.002)
    p.cyl(.05, .045, .022, 'shell', (.075, .4, .15)); p.box(.045, .008, .01, 'gold', (.075, .415, .15), bevel=0)
    p.cyl(.17, .125, .12, 'dark', (0, .44, -.01), n=8); p.cyl(.145, .145, .02, 'steel', (0, .495, -.01), n=16)
    for s in both:
        p.hull([(.13, .1, -.03), (.13, .08, -.16), (.17, .36, -.03), (.17, .46, -.1), (.17, .36, -.24), (.21, .3, -.06), (.2, .16, -.12), (.21, .36, -.18)], 'team', s, .005, .008)
        p.hull([(.17, .42, -.08), (.18, .3, -.1), (.2, .38, -.18), (.28, .54, -.28), (.29, .5, -.3), (.18, .4, -.22)], 'team', s, .003)
        p.hull([(.18, .26, -.1), (.18, .19, -.1), (.19, .22, -.2), (.25, .3, -.27), (.245, .27, -.27), (.18, .26, -.2)], 'shell', s, .002)
        p.cyl(.026, .02, .035, 'steel', (s * .16, .372, .18), 'z', 10); p.cyl(.021, .021, .008, 'amber', (s * .16, .372, .2), 'z', 10)
        p.box(.026, .03, .2, 'steel', (s * .08, .055, .05), (-.3, 0, 0))
    p.hull([(.1, .4, -.14), (.1, .11, -.13), (.09, .36, -.25), (.08, .17, -.26)], 'armor', bevel=.007); louvre(p, (0, .265, -.258), .12, .1, 5, (.06, math.pi, 0))
    p.cyl(.006, .003, .3, 'steel', (-.14, .55, -.06), n=6, tilt=(-.2, 0, 0))

for id in sys.argv[1:] or PARTS:
    bpy.ops.wm.read_factory_settings(use_empty=True); p = Part(id); PARTS[id](p); p.save(materials())
