#!/usr/bin/env python3
"""Audit Jupyter notebooks for missing imports and generate requirements."""

import os
import json
import subprocess
import sys
from pathlib import Path
from collections import defaultdict

NOTEBOOK_DIRS = ['.']  # scans recursively
EXCLUDED = ['venv', '__pycache__', '.ipynb_checkpoints', 'env']

def find_notebooks(root):
    notebooks = []
    for dirpath, _, files in os.walk(root):
        if any(ex in dirpath for ex in EXCLUDED):
            continue
        for f in files:
            if f.endswith('.ipynb'):
                notebooks.append(os.path.join(dirpath, f))
    return notebooks

def extract_imports(notebook_path):
    imports = set()
    try:
        with open(notebook_path, 'r', encoding='utf-8') as f:
            nb = json.load(f)
        for cell in nb.get('cells', []):
            if cell['cell_type'] == 'code':
                source = ''.join(cell['source'])
                lines = source.split('\n')
                for line in lines:
                    line = line.strip()
                    if line.startswith('import '):
                        parts = line.split()[1:]
                        for p in parts:
                            if ',' in p:
                                p = p.split(',')[0]
                            imports.add(p.split('.')[0])
                    elif line.startswith('from '):
                        parts = line.split()
                        if len(parts) >= 2:
                            imports.add(parts[1].split('.')[0])
    except Exception as e:
        print(f"Error reading {notebook_path}: {e}")
    return imports

def main():
    notebooks = find_notebooks('.')
    print(f"Found {len(notebooks)} notebooks.")
    all_imports = defaultdict(list)
    for nb in notebooks:
        imps = extract_imports(nb)
        for imp in imps:
            all_imports[imp].append(nb)

    # Get installed packages
    result = subprocess.run([sys.executable, '-m', 'pip', 'list', '--format=freeze'], capture_output=True, text=True)
    installed = {line.split('==')[0].lower() for line in result.stdout.splitlines() if '==' in line}

    # Standard library (never install)
    stdlib = {'os', 'sys', 'time', 'json', 'csv', 're', 'math', 'random', 'collections', 'itertools', 'typing', 'glob', 'shutil', 'subprocess', 'tempfile', 'pathlib', 'io', 'argparse', 'pickle', 'hashlib'}

    missing_packages = {}
    for pkg, nbs in all_imports.items():
        if pkg.lower() not in installed and pkg not in stdlib:
            missing_packages[pkg] = nbs

    if missing_packages:
        print("\nMissing packages:")
        for pkg, nbs in missing_packages.items():
            print(f"  {pkg}: used in {len(nbs)} notebooks")
    else:
        print("\nAll imported packages are installed.")

    # Generate requirements.txt with version hints
    pkg_version_map = {
        'pandas': 'pandas>=2.0.0',
        'numpy': 'numpy>=1.24.0',
        'matplotlib': 'matplotlib>=3.7.0',
        'seaborn': 'seaborn>=0.12.0',
        'plotly': 'plotly>=5.14.0',
        'scikit-learn': 'scikit-learn>=1.3.0',
        'sklearn': 'scikit-learn>=1.3.0',
        'statsmodels': 'statsmodels>=0.14.0',
        'scipy': 'scipy>=1.10.0',
        'requests': 'requests>=2.31.0',
        'beautifulsoup4': 'beautifulsoup4>=4.12.0',
        'bs4': 'beautifulsoup4>=4.12.0',
        'sqlalchemy': 'sqlalchemy>=2.0.0',
        'tensorflow': 'tensorflow>=2.13.0',
        'torch': 'torch>=2.0.0',
        'transformers': 'transformers>=4.30.0',
        'datasets': 'datasets>=2.14.0',
        'jupyter': 'jupyter>=1.0.0',
        'ipykernel': 'ipykernel>=6.25.0',
        'ipywidgets': 'ipywidgets>=8.0.0',
        'notebook': 'notebook>=7.0.0',
        'jupyterlab': 'jupyterlab>=4.0.0',
        'openpyxl': 'openpyxl>=3.1.0',
        'xlrd': 'xlrd>=2.0.0',
    }
    with open('requirements.txt', 'w') as f:
        for pkg in missing_packages:
            if pkg in pkg_version_map:
                f.write(pkg_version_map[pkg] + '\n')
            else:
                f.write(pkg + '\n')
    print("\n✅ requirements.txt generated.")

if __name__ == '__main__':
    main()