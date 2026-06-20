// Pyodide lab runner v2 – auto‑load required packages
let pyodideReady = false;
let pyodideInstance = null;
let loadedPackages = new Set();

// List of packages available in the standard Pyodide distribution
const AVAILABLE_PACKAGES = new Set([
  'pandas', 'numpy', 'matplotlib', 'scipy', 'scikit-learn', 'statsmodels',
  'sympy', 'requests', 'beautifulsoup4', 'sqlalchemy', 'pytest', 'pytz',
  'dateutil', 'micropip', 'pyparsing', 'cycler', 'kiwisolver', 'pillow',
  'jinja2', 'markupsafe', 'yaml', 'tabulate', 'openpyxl', 'xlrd'
]);

async function loadPyodideRuntime() {
  if (pyodideReady) return pyodideInstance;

  // Show loading message in the lab output area
  const output = document.getElementById('lab-output');
  if (output) output.innerText = 'Loading Python runtime... (first time may take 15–20 seconds)';

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/pyodide/v0.26.1/full/pyodide.js';
    script.onload = async () => {
      try {
        pyodideInstance = await loadPyodide();
        pyodideReady = true;
        console.log('Pyodide ready');
        if (output) output.innerText = 'Runtime ready. You can now run Python code.';
        resolve(pyodideInstance);
      } catch (err) {
        console.error('Pyodide initialization error:', err);
        if (output) output.innerText = `Error loading Pyodide: ${err.message}`;
        reject(err);
      }
    };
    script.onerror = () => {
      const errMsg = 'Failed to load Pyodide script. Check your internet connection.';
      if (output) output.innerText = errMsg;
      reject(new Error(errMsg));
    };
    document.head.appendChild(script);
  });
}

// Extract package names from Python import statements
function findRequiredPackages(code) {
  const imports = new Set();
  // import pandas
  const importRegex = /^\s*import\s+(\w+)/gm;
  // from pandas import DataFrame
  const fromRegex = /^\s*from\s+(\w+)\s+import/gm;
  let match;
  while ((match = importRegex.exec(code)) !== null) imports.add(match[1]);
  while ((match = fromRegex.exec(code)) !== null) imports.add(match[1]);
  // Filter only those that are actually available in Pyodide
  return Array.from(imports).filter(pkg => AVAILABLE_PACKAGES.has(pkg));
}

// Load packages if not already loaded
async function loadPackages(packages) {
  const toLoad = packages.filter(pkg => !loadedPackages.has(pkg));
  if (toLoad.length === 0) return;
  console.log(`Loading packages: ${toLoad.join(', ')}`);
  await pyodideInstance.loadPackage(toLoad);
  toLoad.forEach(pkg => loadedPackages.add(pkg));
}

// Main execution function
async function runPythonCode(code, outputElement) {
  if (!pyodideReady) {
    outputElement.innerText = 'Initialising Python runtime...';
    await loadPyodideRuntime();
  }

  try {
    // Detect and load required packages
    const requiredPackages = findRequiredPackages(code);
    if (requiredPackages.length) {
      outputElement.innerText = `Loading packages: ${requiredPackages.join(', ')} ...`;
      await loadPackages(requiredPackages);
    }

    // Capture stdout
    pyodideInstance.runPython(`
import sys
from io import StringIO
sys.stdout = StringIO()
`);

    await pyodideInstance.runPythonAsync(code);
    const stdout = pyodideInstance.runPython('sys.stdout.getvalue()');
    outputElement.innerText = stdout || 'Program executed successfully (no output).';
  } catch (err) {
    console.error('Python error:', err);
    outputElement.innerText = `Error:\n${err}`;
  }
}

// Export to global scope
window.loadPyodideRuntime = loadPyodideRuntime;
window.runPythonCode = runPythonCode;