"""블렌더로 부품 모델을 만든다. 사용: python scripts/blender/mechs.py sentry porter (pip install bpy가 필요하다)"""
import sys
import bpy
import arm, base, basekit, legs, shoulder, support, tower, weapons  # 부품을 등록한다
from kit import PARTS, Part, materials

for id in sys.argv[1:] or PARTS:
    bpy.ops.wm.read_factory_settings(use_empty=True); p = Part(id); PARTS[id](p); p.save(materials(id))
