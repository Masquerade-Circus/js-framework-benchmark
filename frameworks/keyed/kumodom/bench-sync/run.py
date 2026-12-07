#!/usr/bin/env python3
import argparse
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import statistics as stat
import subprocess

base = Path(__file__).resolve().parent
root = base.parents[3]
parser = argparse.ArgumentParser(description='Mide ejecución síncrona de dos bundles de KumoDOM.')
parser.add_argument('suite', choices=['inventory', 'table'])
parser.add_argument('output', type=Path, help='directorio nuevo para evidencia y resumen')
parser.add_argument('control', type=Path, help='bundle JS autocontenido del control')
parser.add_argument('candidate', type=Path, help='bundle JS autocontenido de la variante')
parser.add_argument('--smoke', action='store_true', help='solo verifica el runner con dos pares por contraste')
for role in ('control', 'candidate'):
    parser.add_argument(f'--{role}-page', choices=['kumodom', 'vanillajs', 'inferno'], default='kumodom')
parser.add_argument('--ab-only', action='store_true', help='omite A/A cuando el ruido ya se midió en el mismo entorno')
args = parser.parse_args()
pages = {'control': args.control_page, 'candidate': args.candidate_page}
if args.suite != 'table' and any(page != 'kumodom' for page in pages.values()):
    parser.error('las páginas de referencia pertenecen a la suite table')
builds = {'control': args.control.resolve(strict=True), 'candidate': args.candidate.resolve(strict=True)}
if any(not path.is_file() or path.stat().st_size == 0 for path in builds.values()):
    parser.error('los bundles deben ser archivos no vacíos')
output = args.output.resolve()
if output.exists() or not output.parent.is_dir():
    parser.error('la salida debe ser un directorio nuevo cuyo padre ya exista')

# Lock the workspace directory (no extra file) so two instances cannot perturb the same campaign.
lock = os.open(root, os.O_RDONLY)
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    parser.error('ya hay una medición síncrona en este repositorio')
output.mkdir()
snapshots = {}
for role, path in builds.items():
    snapshots[role] = output / f'{role}.js'
    shutil.copyfile(path, snapshots[role])
hashes = {role: hashlib.sha256(path.read_bytes()).hexdigest() for role, path in snapshots.items()}
plan = []
pairs = 2 if args.smoke else 20
for pair in range(1, pairs + 1):
    contrasts = ['aa', 'ab'] if (pair - 1) // 2 % 2 else ['ab', 'aa']
    if args.ab_only:
        contrasts = ['ab']
    roles = ['control', 'comparison'] if pair % 2 else ['comparison', 'control']
    for contrast in contrasts:
        for position, role in enumerate(roles, 1):
            plan.append(dict(contrast=contrast, pair=pair, role=role, position=position,
                             build='candidate' if contrast == 'ab' and role == 'comparison' else 'control'))

if args.suite == 'inventory':
    weights = dict.fromkeys(['refresh', 'select', 'apply-private', 'apply-opaque'], 1)
    other = ['private-feed', 'opaque-feed', 'sequence']
else:
    weights = dict.fromkeys(['01_run1k', '02_replace1k', '03_update10th1k_x16', '04_select1k', '05_swap1k',
                            '06_remove-one-1k', '07_create10k', '08_create1k-after1k_x2', '09_clear1k_x8'], 1)
    other = []
effective = 10**9 // os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PAGE_SIZE')
inputs = {'suite': args.suite, 'smoke': args.smoke, 'hashes': hashes, 'paths': {k: str(v) for k, v in builds.items()},
          'pages': pages, 'plan': plan, 'matrixWeights': weights, 'weightPerPair': 1, 'effectiveBytes': effective}
(output / 'inputs.json').write_text(json.dumps(inputs, indent=2) + '\n')
cgroups = set()

def run(*, name, mode, build='control'):
    print(name, flush=True)
    work = output / f'{name}-tmp'
    work.mkdir()
    log = output / f'{name}.log'
    with log.open('x') as stream:
        result = subprocess.run(['systemd-run', '--user', '--wait', '--pipe', f'--working-directory={root}',
                                 '-p', 'MemoryMax=1000000000', '-p', 'MemorySwapMax=0', '-p', 'RuntimeMaxSec=75',
                                 f'--setenv=PATH={os.environ["PATH"]}', 'bash', str(base / 'case.sh'), str(work),
                                 str(base / 'browser.mjs'), mode, args.suite, str(snapshots[build]),
                                  'smoke' if args.smoke else 'full', pages[build]], stdout=stream, stderr=subprocess.STDOUT)
    text = log.read_text()
    required = {f'CASE_MAX {effective}', 'CASE_SWAP_MAX 0', 'CASE_SWAP_PEAK 0', 'CASE_EXIT 0'} | {
        f'CASE_EVENT {event} 0' for event in ('max', 'oom', 'oom_kill', 'oom_group_kill')}
    if result.returncode or not required.issubset(text.splitlines()):
        raise RuntimeError(f'Caso inválido. Consulta {log}')
    fields = dict(re.findall(r'^CASE_(CGROUP|PEAK) (.+)$', text, re.M))
    peak = int(fields['PEAK'])
    if fields['CGROUP'] in cgroups or not 0 < peak <= effective:
        raise RuntimeError(f'Cgroup inválido. Consulta {log}')
    cgroups.add(fields['CGROUP'])
    payload = json.loads(re.search(r'^RESULT (.+)$', text, re.M)[1])
    if payload['mode'] != mode or (mode != 'sandbox' and (payload['sha256'] != hashes[build] or payload['suite'] != args.suite or payload['page'] != pages[build])):
        raise RuntimeError(f'Entradas distintas a las registradas. Consulta {log}')
    return {**payload, 'peakBytes': peak, 'cgroup': fields['CGROUP']}

try:
    environment = run(name='sandbox', mode='sandbox')
    def check_environment(result):
        if any(result[key] != environment[key] for key in ('node', 'browser')):
            raise RuntimeError('Cambió la versión de Chrome o Node durante la campaña')

    for build in builds:
        check_environment(run(name=f'parity-{build}', mode='parity', build=build))
    observations = {'ab': {}} if args.ab_only else {'ab': {}, 'aa': {}}
    metrics = ['boot', *weights, *other]
    for row in plan:
        contrast, pair, role = (row[key] for key in ('contrast', 'pair', 'role'))
        name = f'{contrast}-{pair:02}-{row["position"]}-{role}'
        result = run(name=name, mode='measure', build=row['build'])
        check_environment(result)
        times = result['times']
        if set(times) != set(metrics) or any(len(values) != (1 if key == 'boot' else result['samples'])
                                             for key, values in times.items()):
            raise RuntimeError(f'Muestras incompletas en {name}')
        observations[contrast].setdefault(pair, {})[role] = {**row, 'log': f'{name}.log', 'peakBytes': result['peakBytes'],
            'medianUs': {key: stat.median(values) for key, values in times.items()}}

    summary = {}
    for contrast, entries in observations.items():
        if len(entries) != pairs:
            raise RuntimeError('Comparación incompleta')
        for pair in entries.values():
            a, b = pair['control']['medianUs'], pair['comparison']['medianUs']
            pair['ratios'] = {key: b[key] / a[key] for key in metrics if min(a[key], b[key]) > 0}
            if all(key in pair['ratios'] for key in weights):
                pair['ratios']['matrix'] = math.exp(stat.mean(math.log(pair['ratios'][key]) for key in weights))
        stats = summary[contrast] = {}
        for key in [*metrics, 'matrix']:
            values = [entry['ratios'][key] for entry in entries.values() if key in entry['ratios']]
            stats[key] = {'validRatios': len(values)}
            if len(values) != pairs:
                continue  # No reemplazar ceros medidos por un valor arbitrario.
            by_order = {str(position): stat.geometric_mean(entry['ratios'][key] for entry in entries.values()
                        if entry['control']['position'] == position) for position in (1, 2)}
            q = stat.quantiles(values, n=4, method='inclusive')
            stats[key].update(wgm=stat.geometric_mean(values), wgmByControlPosition=by_order, iqr=[q[0], q[2]],
                              faster=sum(value < 1 for value in values))
    (output / 'summary.json').write_text(json.dumps({**inputs, 'environment': environment, 'results': summary,
                                                     'observations': observations}, indent=2) + '\n')
    print(f'{output / "summary.json"} ({pairs} pares por contraste, {"solo verificación" if args.smoke else "diagnóstico"})')
finally:
    os.close(lock)
