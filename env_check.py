#!/usr/bin/env python3
"""Validate that all required packages are installed."""
import sys
import subprocess

REQUIRED = [
    'pandas', 'numpy', 'matplotlib', 'seaborn', 'plotly',
    'scikit-learn', 'statsmodels', 'scipy', 'requests',
    'beautifulsoup4', 'sqlalchemy', 'jupyter', 'ipykernel', 'ipywidgets'
]

missing = []
for pkg in REQUIRED:
    try:
        __import__(pkg)
    except ImportError:
        missing.append(pkg)

if missing:
    print(f"⚠️ Missing packages: {', '.join(missing)}")
    print("Install with: pip install " + ' '.join(missing))
    sys.exit(1)
else:
    print("✅ All required packages are installed.")