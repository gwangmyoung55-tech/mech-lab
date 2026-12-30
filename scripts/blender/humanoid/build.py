"""사람형 부품 모델을 Blender로 만든다.

  python scripts/blender/humanoid/build.py marksman           처음부터 만들어 blender/<id>.blend와 src/models/<id>.glb를 덮어쓴다
  python scripts/blender/humanoid/build.py --export marksman  blender/<id>.blend를 직접 고친 뒤 게임 모델로만 내보낸다

bpy가 있는 파이썬이 필요하다(pip install bpy==5.3.1). Blender가 깔려 있으면 blender -b -P scripts/blender/humanoid/build.py -- marksman
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import bpy
from kit import ROOT, export
from parts import PARTS

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ids = [a for a in args if a != '--export']
if not ids or any(i not in PARTS for i in ids): sys.exit(f'만들 부품을 적어 주세요: {" ".join(PARTS)}')
for i in ids:
    if '--export' in args:
        bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, 'blender', f'{i}.blend')); export(i)
    else: PARTS[i]()
