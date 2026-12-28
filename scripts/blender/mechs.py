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
    'visor': (0x9ff4ff, 0, 1, 0x35c8e0), 'amber': (0xffb066, 0, 1, 0xd9641e),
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
    p.hull([(.012, .142, .132), (0, .165, .124), (0, .122, .142)], 'visor', bevel=0)

@part
def sentry(p):
    # 허리 마디 없이 가슴이 골반에 바로 얹힌다
    p.hull([(.128, -.012, .085), (.13, -.012, -.09), (.145, .12, .1), (.15, .12, -.1), (0, -.012, .115), (0, .12, .125)], 'dark', bevel=.008)
    for s in both: p.hull([(.1, .0, .1), (.142, .0, .02), (.142, .0, -.07), (.158, .125, .03), (.16, .125, -.08), (.11, .11, .115), (.125, .0, .09)], 'armor', s, .005)
    with p.frame((0, -.055, 0)): sentry_top(p)

def sentry_top(p):
    # 가슴: 어두운 뼈대 위에 뾰족한 가슴판
    p.hull([(.135, .11, .09), (.14, .11, -.09), (.17, .3, .09), (.17, .3, -.1), (.15, .41, .03), (.14, .415, -.09)], 'armor', bevel=.006, panel=.012)
    for s in both:
        p.hull([(.055, .425, .05), (.185, .43, .0), (.195, .35, .1), (.075, .325, .2), (.062, .385, .165), (.16, .27, .115), (.08, .28, .15)], 'team', s, .004, .006)
        p.hull([(.075, .3, .155), (.16, .262, .115), (.145, .14, .1), (.065, .13, .135), (.15, .2, .08)], 'shell', s, .003)
        louvre(p, (s * .137, .345, .152), .05, .032, 3, (-.35, s * .45, 0))
        p.bar((s * .06, .425, .06), (s * .012, .372, .19), 'gold', .012)
        # 어깨: 바깥으로 치솟은 칼날
        p.hull([(.13, .4, .05), (.13, .4, -.07), (.13, .3, .06), (.13, .3, -.08), (.28, .39, .04), (.28, .39, -.05), (.28, .32, .04), (.28, .32, -.05)], 'armor', s, .007)
        p.hull([(.19, .435, -.08), (.19, .44, .07), (.29, .47, 0), (.46, .58, -.16), (.37, .43, .085), (.365, .345, .06), (.365, .345, -.09), (.24, .33, .085), (.24, .33, -.09)], 'team', s, .005, .007)
        p.hull([(.215, .335, .088), (.215, .335, -.09), (.37, .345, .066), (.37, .345, -.095), (.23, .3, .065), (.23, .3, -.075), (.375, .26, -.01)], 'shell', s, .003)
        p.box(.05, .012, .012, 'team_glow', (s * .31, .4, .093), (0, 0, s * .1), 0)
    # 가슴 가운데: 위에서 아래로 겹친 쐐기 장갑
    p.hull([(.07, .36, .1), (.055, .15, .1), (.06, .35, .15), (.045, .16, .13)], 'frame', bevel=.003)
    p.hull([(.05, .37, .13), (.058, .3, .145), (0, .375, .165), (0, .27, .222), (.045, .285, .12)], 'shell', bevel=.004)
    p.hull([(.052, .29, .13), (.046, .225, .135), (0, .275, .196), (0, .195, .186), (.04, .22, .11)], 'team', bevel=.004)
    p.hull([(.042, .215, .12), (.034, .15, .11), (0, .2, .17), (0, .125, .145), (.03, .15, .09)], 'dark', bevel=.004)
    # 등: 추진기 배낭과 날개
    p.hull([(.075, .3, -.08), (.09, .4, -.08), (.05, .455, -.12), (.085, .38, -.3), (.07, .3, -.31), (.045, .425, -.29), (.05, .33, -.36)], 'armor', bevel=.006, panel=.008)
    p.hull([(.03, .45, -.1), (.02, .475, -.16), (.03, .43, -.29), (.012, .37, -.36), (.02, .42, -.3)], 'team', bevel=.003)
    louvre(p, (0, .32, -.335), .07, .035, 3, (.5, math.pi, 0))
    for s in both:
        thruster(p, (s * .055, .265, -.2), .026, (.5, 0, 0))
        p.hull([(.07, .4, -.17), (.07, .31, -.2), (.085, .37, -.27), (.3, .6, -.37), (.32, .56, -.4), (.26, .47, -.35), (.1, .36, -.18)], 'team', s, .003)
        p.hull([(.08, .32, -.2), (.09, .28, -.25), (.095, .33, -.24), (.23, .33, -.38), (.22, .3, -.37), (.1, .29, -.2)], 'shell', s, .002)
    p.hull([(.075, .4, .06), (.08, .4, -.08), (.05, .455, -.07), (.045, .43, .055)], 'dark', bevel=.005)
    with p.frame((0, .425, .02), k=1.14): sentry_head(p)

@part
def rapid(p):
    # 위팔: 어깨 장갑 아래로 길게 내려온다
    p.cyl(.05, .05, .13, 'frame', (.03, 0, 0), 'x')
    p.hull([(.045, .03, .045), (.13, .03, .045), (.045, .03, -.06), (.13, .03, -.06), (.05, -.15, .04), (.125, -.15, .04), (.05, -.15, -.055), (.125, -.15, -.055), (.14, -.08, .0)], 'armor', 1, .006)
    p.hull([(.13, -.03, .03), (.13, -.03, -.05), (.148, -.08, -.01), (.128, -.15, .02), (.128, -.15, -.04)], 'shell', 1, .003)
    p.cyl(.045, .045, .115, 'steel', (.088, -.19, -.01), 'x')
    with p.group('gun', (.088, -.195, 0)), p.frame((0, 0, 0), k=1.22):
        # 아래팔: 손목 쪽으로 가늘어지고 팔꿈치에 칼날이 선다
        p.hull([(-.052, -.045, -.05), (.052, -.045, -.05), (-.056, .05, -.045), (.056, .05, -.045), (-.036, -.04, .19), (.036, -.04, .19), (-.036, .035, .19), (.036, .035, .19), (.0, .068, .02), (0, -.062, .03)], 'armor', 1, .006, .008)
        p.hull([(.05, .0, -.05), (.068, .02, .0), (.05, .058, .0), (.04, .03, .19), (.044, -.004, .16), (.06, .1, -.2), (.052, .065, -.06)], 'team', 1, .003)
        p.cyl(.028, .028, .04, 'frame', (0, 0, .2), 'z'); p.box(.066, .066, .07, 'dark', (0, 0, .24), bevel=.012)
        with p.frame((0, .0, .01)):
            p.box(.03, .09, .04, 'frame', (0, .0, .24))
            p.slab('x', [(.07, .045), (.08, .095), (.36, .1), (.43, .065), (.42, .02), (.2, .022)], .06, 'dark', taper=.15)
            p.slab('x', [(.08, .08), (.14, .122), (.31, .118), (.42, .068), (.3, .075)], .072, 'team', taper=.1, bevel=.003)
            p.slab('x', [(.29, .03), (.345, .03), (.325, -.105), (.27, -.085)], .04, 'armor', taper=.12)
            p.box(.022, .024, .09, 'frame', (0, .13, .23)); p.box(.015, .015, .006, 'visor', (0, .132, .277), bevel=0)
            p.slab('x', [(.38, .014), (.38, .078), (.5, .066), (.53, .045), (.5, .024)], .046, 'shell', taper=.15, bevel=.003); p.box(.052, .01, .08, 'team_glow', (0, .045, .44), bevel=0)
            p.cyl(.016, .014, .13, 'steel', (0, .045, .56), 'z', 8); p.cyl(.025, .022, .05, 'frame', (0, .045, .61), 'z', 8)
            p.slab('x', [(.38, .01), (.43, -.03), (.63, .012), (.45, .016)], .011, 'shell', bevel=.002)

# ── 두발이: 앞으로 굽는 무릎과 큰 발
@part
def biped(p):
    p.hull([(.1, .745, .1), (.1, .745, -.1), (.115, .69, .09), (.115, .69, -.1), (.05, .56, .04), (.05, .56, -.06)], 'frame', bevel=.005)
    p.hull([(.13, .765, .1), (.135, .765, -.1), (.125, .72, .1), (.13, .72, -.105), (0, .765, .135), (0, .72, .135)], 'dark', bevel=.005)
    p.hull([(.03, .75, .125), (.036, .67, .13), (0, .74, .165), (0, .66, .17), (0, .53, .1), (.03, .6, .07)], 'shell', bevel=.004); p.box(.03, .012, .01, 'team_glow', (0, .705, .168), bevel=0)
    p.hull([(.085, .75, -.1), (.1, .74, -.13), (.07, .56, -.19), (.05, .55, -.15), (0, .74, -.15), (0, .53, -.2)], 'team', bevel=.005)
    for s in both:
        p.hull([(.045, .755, .115), (.14, .755, .09), (.05, .67, .16), (.15, .67, .13), (.075, .535, .17), (.11, .55, .16), (.09, .6, .11)], 'team', s, .005)
        p.hull([(.07, .59, .166), (.125, .59, .15), (.092, .505, .185), (.09, .57, .13)], 'shell', s, .002)
        with p.group('legA' if s > 0 else 'legB', (s * .12, .66, 0)), p.frame((0, 0, 0), (0, s * .2, s * .07)), p.frame((0, -.66, 0)):
            p.cyl(.06, .06, .13, 'frame', (s * .01, .65, 0), 'x')
            # 허벅지와 바깥 치마 칼날
            p.hull([(-.045, .67, .05), (.055, .67, .05), (-.045, .67, -.06), (.055, .67, -.06), (-.055, .55, .07), (.065, .55, .07), (-.045, .42, .06), (.055, .42, .06), (-.045, .43, -.045), (.055, .43, -.045)], 'armor', s, .007)
            p.hull([(.075, .745, .05), (.075, .745, -.07), (.1, .69, .09), (.118, .64, 0), (.1, .68, -.12), (.09, .56, .05), (.1, .47, -.09), (.075, .6, 0)], 'team', s, .005, .008)
            # 무릎: 위로 솟은 뿔
            p.cyl(.05, .05, .14, 'steel', (s * .005, .4, .01), 'x')
            p.hull([(-.045, .45, .055), (.055, .45, .055), (-.04, .34, .06), (.05, .34, .06), (.005, .54, .1), (.005, .42, .15), (.005, .31, .1)], 'team', s, .004)
            # 정강이: 종아리가 부풀고 발목으로 좁아진다
            p.hull([(-.055, .36, .055), (.065, .36, .055), (-.05, .37, -.06), (.06, .37, -.06), (-.066, .24, -.115), (.08, .24, -.115), (-.068, .25, .03), (.082, .25, .03), (-.045, .09, .05), (.055, .09, .05), (-.04, .08, -.045), (.05, .08, -.045)], 'armor', s, .007)
            p.hull([(-.034, .345, .06), (.044, .345, .06), (.005, .33, .115), (-.022, .13, .06), (.032, .13, .06), (.005, .1, .09), (.005, .23, .125)], 'shell', s, .004)
            for x in (-.048, .058): p.box(.01, .13, .01, 'frame', (s * x, .235, .052), bevel=0)
            p.hull([(.07, .35, -.03), (.085, .2, -.08), (.08, .16, .0), (.095, .29, .01), (.105, .4, -.19), (.09, .27, -.13)], 'team', s, .003)
            thruster(p, (s * .008, .19, -.115), .024, (.35, 0, 0)); louvre(p, (s * .008, .29, -.1), .07, .05, 3, (-.4, math.pi, 0))
            # 발: 두 갈래 발끝과 뒤꿈치 발톱
            p.cyl(.04, .04, .11, 'steel', (s * .005, .085, -.01), 'x')
            p.hull([(-.06, 0, -.1), (.07, 0, -.1), (-.066, 0, .1), (.076, 0, .1), (-.04, .085, -.055), (.05, .085, -.055), (-.045, .078, .05), (.055, .078, .05)], 'dark', s, .005)
            for a, b in ((-.07, .0), (.01, .08)): m = (a + b) / 2; p.hull([(a, 0, .08), (b, 0, .08), (a + .008, .07, .05), (b - .008, .07, .05), (a + .01, 0, .19), (b - .01, 0, .19), (m, 0, .225), (m, .045, .16)], 'armor', s, .004)
            p.hull([(-.045, .16, .025), (.055, .16, .025), (.005, .15, .08), (-.05, .07, .09), (.06, .07, .09), (.005, .055, .165), (-.05, .07, .0), (.06, .07, .0)], 'team', s, .004)
            p.hull([(-.03, 0, -.08), (.04, 0, -.08), (.005, .1, -.07), (.005, 0, -.18), (.005, .05, -.13)], 'shell', s, .003)

# ── 어깨포와 저격포
@part
def twin(p):
    p.hull([(-.06, -.03, .07), (.07, -.03, .07), (-.06, -.03, -.09), (.07, -.03, -.09), (-.045, .04, .06), (.075, .04, .06), (-.045, .04, -.1), (.075, .04, -.1)], 'dark', 1, .005)
    # 포탑 몸체: 뭉툭하고 두껍다
    p.hull([(-.075, .025, .11), (.105, .025, .11), (-.075, .03, -.18), (.105, .03, -.18), (-.08, .12, .17), (.11, .12, .17), (-.08, .12, -.22), (.11, .12, -.22), (-.06, .165, .12), (.09, .165, .12), (-.06, .17, -.17), (.09, .17, -.17)], 'armor', 1, .008, .01)
    p.hull([(-.085, .13, .12), (.115, .13, .12), (-.085, .12, -.2), (.115, .12, -.2), (-.055, .205, .06), (.085, .205, .06), (-.055, .215, -.15), (.085, .215, -.15), (.015, .16, .21), (.015, .18, -.26)], 'team', 1, .006, .01)
    p.hull([(.112, .15, .06), (.112, .06, .1), (.112, .05, -.1), (.13, .1, -.02), (.112, .15, -.14)], 'shell', 1, .003)
    p.hull([(.0, .2, -.06), (.03, .2, -.06), (.015, .3, -.24), (.0, .2, -.17), (.03, .2, -.17)], 'team', 1, .002); louvre(p, (.015, .09, -.21), .12, .06, 4, (0, math.pi, 0))
    with p.group('gun', (.02, .09, 0)):
        p.cyl(.06, .055, .1, 'frame', (0, 0, .18), 'z', 10)
        p.cyl(.026, .026, .34, 'team_glow', (0, 0, .36), 'z', 8)
        for y in (1, -1): p.slab('x', [(.16, y * .028), (.17, y * .07), (.36, y * .066), (.53, y * .05), (.53, y * .026)], .056, 'dark', taper=.1, bevel=.003)
        for z in (.27, .39): p.box(.095, .135, .035, 'steel', (0, 0, z), bevel=.008)
        p.cyl(.056, .068, .08, 'frame', (0, 0, .54), 'z', 8); p.cyl(.07, .07, .014, 'gold', (0, 0, .515), 'z', 8); p.cyl(.036, .036, .006, 'team_glow', (0, 0, .582), 'z', 8)

@part
def sniper(p):
    # 받침: 몸통과 이어지는 굵은 목
    p.hull([(.14, -.02, .08), (.14, -.02, -.12), (.09, .1, .07), (.09, .1, -.16), (.13, .04, -.02)], 'dark', bevel=.007)
    p.hull([(.06, .05, .16), (.07, .07, -.26), (.075, .15, .2), (.08, .16, -.28), (.045, .235, .1), (.05, .24, -.22)], 'dark', bevel=.006)
    for s in both:
        p.hull([(.07, .07, .1), (.075, .06, -.2), (.1, .16, .12), (.1, .17, -.22), (.06, .24, .06), (.06, .25, -.2), (.085, .13, .26), (.085, .33, -.42), (.09, .2, -.3)], 'team', s, .004, .01)
        p.box(.006, .014, .2, 'team_glow', (s * .102, .165, -.05), bevel=0)
    p.slab('x', [(-.24, .2), (-.46, .19), (-.5, .03), (-.43, .04), (-.38, .11), (-.24, .09)], .055, 'armor', taper=.1); p.slab('x', [(-.3, .215), (-.45, .205), (-.47, .18), (-.3, .19)], .062, 'shell', bevel=.003)
    p.box(.03, .05, .12, 'steel', (0, .26, -.05)); p.cyl(.038, .046, .26, 'frame', (0, .31, -.03), 'z', 12); p.cyl(.05, .05, .02, 'gold', (0, .31, .09), 'z', 12); p.cyl(.038, .038, .006, 'visor', (0, .31, .103), 'z', 12)
    with p.group('gun', (0, .17, 0)):
        p.cyl(.017, .017, .84, 'team_glow', (0, 0, .62), 'z', 6)
        p.slab('x', [(.1, .02), (.12, .075), (.5, .06), (1.1, .04), (1.12, .018)], .046, 'shell', taper=.15, bevel=.004)
        p.slab('x', [(.1, -.02), (.12, -.085), (.46, -.075), (.6, -.05), (1.1, -.036), (1.12, -.018)], .05, 'dark', taper=.15, bevel=.004)
        for z in (.3, .52, .74, .94): p.box(.066 - z * .012, .15 - z * .06, .028, 'steel', (0, 0, z), bevel=.005)
        p.hull([(.034, .04, 1.06), (.034, -.04, 1.06), (.04, .03, 1.2), (.04, -.03, 1.2), (0, .06, 1.1), (0, -.06, 1.1)], 'frame', bevel=.004)
        for s in both: p.hull([(.035, .015, 1.08), (.035, -.015, 1.08), (.038, 0, 1.18), (.085, 0, 1.02)], 'team', s, .002)
        p.hull([(.008, .05, 1.0), (.008, .05, 1.16), (0, .12, .96)], 'team', bevel=.001)

# ── 어깨형: 솟은 어깨 사이에 뱃머리처럼 겹친 장갑
@part
def porter(p):
    # 허리 마디 없이 상체가 골반에 바로 얹힌다
    p.hull([(.135, -.012, .1), (.14, -.012, -.11), (.175, .1, .115), (.18, .1, -.14), (0, -.012, .125), (0, .1, .14)], 'dark', bevel=.008)
    for s in both: p.hull([(.11, .0, .112), (.15, .0, .03), (.15, .0, -.08), (.19, .11, .04), (.192, .11, -.1), (.13, .1, .13), (.135, .0, .105)], 'armor', s, .005)
    for s in both:
        p.hull([(.15, .13, .13), (.16, .13, -.15), (.25, .13, .11), (.26, .13, -.13), (.27, .02, .07), (.275, .02, -.09), (.2, -.07, .1), (.21, -.07, -.1), (.25, -.08, 0)], 'team', s, .009, .012)
        p.hull([(.17, .0, .13), (.24, .0, .11), (.2, -.09, .12), (.24, -.08, .09), (.19, -.05, .07)], 'dark', s, .005)
    with p.frame((0, -.066, 0), k=1.1): porter_top(p)

def porter_top(p):
    p.hull([(.165, .1, .115), (.17, .1, -.15), (.25, .24, .12), (.26, .24, -.2), (.2, .4, .0), (.21, .42, -.18)], 'armor', bevel=.008, panel=.014)
    for s in both:
        # 어깨: 앞뒤로 뾰족하고 바깥 위로 칼날이 선다
        p.hull([(.24, .22, .05), (.24, .2, -.1), (.25, .5, .1), (.25, .54, -.16), (.38, .54, .06), (.4, .53, -.16), (.39, .4, .21), (.27, .38, .2), (.39, .24, .08), (.38, .22, -.12), (.41, .42, -.25), (.26, .42, -.25)], 'team', s, .008, .012)
        p.hull([(.25, .515, .1), (.39, .515, .08), (.255, .558, .06), (.385, .558, .04), (.25, .53, -.17), (.4, .53, -.17), (.26, .558, -.13), (.385, .558, -.13)], 'dark', s, .004)
        p.hull([(.275, .42, .185), (.275, .29, .16), (.33, .35, .27), (.385, .41, .19), (.38, .29, .13)], 'shell', s, .004)
        p.hull([(.4, .5, -.05), (.4, .4, -.02), (.41, .4, -.22), (.45, .52, -.24), (.45, .4, -.12), (.44, .5, -.06), (.405, .52, -.2)], 'dark', s, .006)
        p.box(.06, .012, .012, 'team_glow', (s * .33, .47, .152), (-.75, 0, 0), 0)
        p.cyl(.022, .022, .2, 'steel', (s * .2, .17, .08), tilt=(.2, 0, -s * .7))
        p.hull([(.13, .28, .13), (.13, .17, .12), (.2, .31, .14), (.21, .2, .1), (.15, .24, .2)], 'dark', s, .003); louvre(p, (s * .175, .245, .158), .05, .07, 4, (-.1, s * .5, 0))
    # 뱃머리처럼 겹친 앞가슴 장갑. 창이나 얼굴로 보이는 것은 두지 않는다
    p.hull([(.13, .32, -.02), (.11, .18, .02), (.06, .17, .22), (.1, .31, .24), (0, .2, .34), (0, .285, .385)], 'armor', bevel=.006)
    p.hull([(.14, .42, -.04), (.15, .31, -.02), (.12, .29, .2), (.1, .37, .19), (0, .275, .41), (0, .325, .37), (0, .43, .1), (.08, .445, .02)], 'team', bevel=.007, panel=.012)
    p.hull([(.085, .47, -.06), (.1, .43, .0), (.055, .4, .16), (0, .385, .25), (0, .455, .08), (0, .49, -.05)], 'armor', bevel=.006)
    p.hull([(.016, .49, -.04), (.016, .46, .08), (.01, .34, .375), (0, .355, .385), (0, .505, -.03), (0, .475, .09)], 'gold', bevel=.002)
    p.hull([(.085, .285, .27), (.08, .2, .2), (.05, .15, .16), (0, .275, .405), (0, .15, .28)], 'dark', bevel=.004)
    p.hull([(.09, .33, -.04), (.08, .47, -.04), (.055, .49, -.08), (.1, .42, -.2), (.1, .33, -.2)], 'armor', bevel=.006)
    p.hull([(.025, .485, -.05), (.02, .52, -.12), (.012, .6, -.26), (.02, .43, -.2)], 'team', bevel=.002)  # 등지느러미
    for s in both:
        p.hull([(.1, .3, .24), (.13, .32, .02), (.18, .3, .0), (.25, .28, .08), (.13, .285, .2)], 'shell', s, .002)  # 앞날개
    p.hull([(.14, .42, -.16), (.15, .13, -.14), (.13, .38, -.3), (.12, .24, -.335), (.12, .14, -.26)], 'dark', bevel=.008)
    louvre(p, (0, .305, -.325), .17, .08, 5, (.3, math.pi, 0))
    for s in both: thruster(p, (s * .11, .42, -.25), .036, (math.pi - .6, 0, 0))

# ── 탑형: 포탑을 받치는 쐐기꼴 장갑
@part
def watchtower(p):
    # 골반에 바로 얹힌 몸통이 포까지 곧게 올라간다
    p.hull([(.13, -.012, .09), (.135, -.012, -.1), (.145, .2, .1), (.15, .2, -.13), (.12, .47, .07), (.13, .48, -.16), (0, -.012, .12)], 'dark', bevel=.008)
    p.hull([(.12, .49, .08), (.125, .49, -.16), (.13, .43, .1), (.14, .43, -.17), (0, .49, .11), (0, .43, .14)], 'armor', bevel=.006)
    # 앞가슴: 세 겹의 쐐기
    p.hull([(.1, .02, .1), (.11, .16, .1), (0, .0, .15), (0, .15, .25), (.06, .17, .08)], 'shell', bevel=.005)
    p.hull([(.14, .16, .0), (.13, .12, .1), (.155, .28, .0), (.14, .27, .12), (0, .11, .22), (0, .25, .33)], 'armor', bevel=.006, panel=.01)
    p.hull([(.165, .25, -.04), (.155, .25, .12), (.15, .36, -.04), (.125, .4, .07), (0, .225, .42), (0, .27, .4), (0, .45, .11)], 'team', bevel=.006, panel=.012)
    p.hull([(.011, .452, .09), (.009, .27, .405), (0, .465, .1), (0, .285, .425), (.008, .235, .425)], 'gold', bevel=.0015)
    for s in both:
        # 옆 날개: 다리 옆에서 포 옆까지 길게 선다
        p.hull([(.145, .02, .02), (.15, .03, -.1), (.16, .3, .08), (.16, .44, .02), (.17, .46, -.16), (.2, .28, -.02), (.205, .36, -.12), (.18, .1, -.06), (.24, .7, -.3), (.22, .62, -.28)], 'team', s, .005, .01)
        p.hull([(.17, .3, -.08), (.17, .16, -.06), (.2, .24, -.16), (.3, .4, -.36), (.18, .28, -.2)], 'shell', s, .002)
        for i in range(3): p.box(.01, .045, .014, 'frame', (s * (.128 - i * .022), .2, .16 + i * .037), (0, s * .55, 0), 0)
        thruster(p, (s * .055, .13, -.2), .026, (.5, 0, 0))
    p.hull([(.1, .42, -.13), (.105, .15, -.12), (.085, .37, -.25), (.075, .19, -.27), (0, .3, -.29)], 'armor', bevel=.007); louvre(p, (0, .34, -.262), .1, .06, 4, (.1, math.pi, 0))
    p.cyl(.005, .003, .26, 'steel', (-.1, .6, -.1), n=6, tilt=(-.2, 0, 0))

for id in sys.argv[1:] or PARTS:
    bpy.ops.wm.read_factory_settings(use_empty=True); p = Part(id); PARTS[id](p); p.save(materials())
