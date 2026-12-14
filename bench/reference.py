"""Mesure : temps et valeurs de chaque étape.

Usage : python bench/reference.py saison.yaml workers secondes_par_etape [cp-sat|highs]
"""

import sys
import time

from planificateur import config
from planificateur.resolution import Options, solve

path, workers, limit = sys.argv[1], int(sys.argv[2]), float(sys.argv[3])
solver = sys.argv[4] if len(sys.argv) > 4 else "cp-sat"
start = time.perf_counter()
result = solve(config.load(path), Options(time_limit=limit, workers=workers, solver=solver))
print(
    f"solveur={solver} workers={workers} limite={limit}s statut={result.status} "
    f"total={time.perf_counter() - start:.1f}s"
)
for stage in result.stages:
    proof = "prouvé" if stage.proven else "non prouvé"
    print(f"  {stage.name} ({stage.label}) : {stage.value} {proof}")
