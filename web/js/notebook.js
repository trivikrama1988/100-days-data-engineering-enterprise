// notebook.js — v17 FINAL
// Complete, properly formatted version merging all three generations:
//   • Original: suppressCommentNodes() + sandbox notice detection
//   • Session 2 (notebook_fixed.js): editable textarea, Bug 3 thunk fix
//   • Session 3 (v17): button text 'Run' only (CSS ::before adds ▶),
//                       .cell-lang-label span from JS (CSS ::before killed)
'use strict';

// ── Module-level singletons ───────────────────────────────────────────────────
let _pyodideReady   = false;
let _pyodideInst    = null;
let _loadedPkgs     = new Set();
let _loadPromise    = null;
let _shimInstalled  = false;

const AVAILABLE_PACKAGES = new Set([
    'pandas', 'numpy', 'matplotlib', 'scipy', 'scikit-learn', 'statsmodels',
    'sympy', 'requests', 'beautifulsoup4', 'sqlalchemy', 'pytest', 'pytz',
    'dateutil', 'micropip', 'pyparsing', 'cycler', 'kiwisolver', 'pillow',
    'jinja2', 'markupsafe', 'yaml', 'tabulate', 'openpyxl', 'xlrd'
]);

// ── Status bar ────────────────────────────────────────────────────────────────
function setStatus(msg, type) {
    const el = document.getElementById('notebook-status');
    if (!el) return;
    el.textContent = msg;
    el.className   = 'notebook-status' + (type ? ' ' + type : '');
    el.style.display = msg ? 'flex' : 'none';
}

// ── Pyodide loader ────────────────────────────────────────────────────────────
// Uses globalThis.loadPyodide (injected by the CDN script) to avoid shadowing
// that global with a local function of the same name.
function loadPyodideRuntime() {
    if (_pyodideReady) return Promise.resolve(_pyodideInst);
    if (_loadPromise)  return _loadPromise;

    setStatus('Loading Python runtime (first run ~15–20 s)…', 'loading');

    _loadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src   = 'https://cdn.jsdelivr.net/pyodide/v0.26.1/full/pyodide.js';

        script.onload = async () => {
            try {
                _pyodideInst  = await globalThis.loadPyodide();
                _pyodideReady = true;
                setStatus('Ready — edit any cell, then click Run or press Ctrl+Enter.', 'ready');
                resolve(_pyodideInst);
            } catch (err) {
                setStatus('Runtime error: ' + err.message, 'error');
                reject(err);
            }
        };

        script.onerror = () => {
            const msg = 'Failed to load Pyodide. Check your internet connection.';
            setStatus(msg, 'error');
            reject(new Error(msg));
        };

        document.head.appendChild(script);
    });

    return _loadPromise;
}

// ── Package auto-detection ────────────────────────────────────────────────────
function findRequiredPackages(code) {
    const seen  = new Set();
    const re1   = /^\s*import\s+(\w+)/gm;
    const re2   = /^\s*from\s+(\w+)\s+import/gm;
    let m;
    while ((m = re1.exec(code)) !== null) seen.add(m[1]);
    while ((m = re2.exec(code)) !== null) seen.add(m[1]);
    return [...seen].filter(p => AVAILABLE_PACKAGES.has(p));
}

async function ensurePackages(pkgs) {
    const toLoad = pkgs.filter(p => !_loadedPkgs.has(p));
    if (!toLoad.length) return;
    await _pyodideInst.loadPackage(toLoad);
    toLoad.forEach(p => _loadedPkgs.add(p));
}

// ── Browser sandbox shim ──────────────────────────────────────────────────────
// Stubs OS-level modules (resource, subprocess, fcntl) that are unavailable
// in the WebAssembly environment.
function installShim() {
    if (_shimInstalled || !_pyodideReady) return;
    _pyodideInst.runPython(`
import sys as _sys, types as _types

if 'resource' not in _sys.modules:
    _r = _types.ModuleType('resource')
    _r.RLIMIT_NOFILE = 7; _r.RLIMIT_AS = 5; _r.RLIMIT_CPU = 0
    _r.getrlimit = lambda x: (1024, 4096)
    _r.setrlimit = lambda x, v: None
    _sys.modules['resource'] = _r

if 'subprocess' not in _sys.modules:
    _sp = _types.ModuleType('subprocess')
    class _CP:
        def __init__(self, args, returncode=0, stdout='', stderr=''):
            self.args = args; self.returncode = returncode
            self.stdout = stdout; self.stderr = stderr
    def _run(args, **kw):
        cmd = ' '.join(str(a) for a in args) if isinstance(args, (list, tuple)) else str(args)
        msg = f'[BROWSER SANDBOX] subprocess unavailable — run locally: {cmd}'
        print(msg)
        return _CP(args, stderr=msg)
    _sp.run = _run; _sp.PIPE = -1; _sp.STDOUT = -2; _sp.CompletedProcess = _CP
    _sys.modules['subprocess'] = _sp

if 'fcntl' not in _sys.modules:
    _fc = _types.ModuleType('fcntl')
    _fc.fcntl = lambda *a, **k: 0
    _sys.modules['fcntl'] = _fc
`);
    _shimInstalled = true;
}

// ── Shell-magic sanitiser ─────────────────────────────────────────────────────
// Converts IPython !cmd lines → print stubs that explain the limitation.
function sanitiseCode(code) {
    return code.replace(/^(\s*)!(.+)$/gm, (_, indent, cmd) => {
        const safe = cmd.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        return `${indent}print(f'[BROWSER SANDBOX] Shell commands unavailable.\\n  To run locally: ${safe}')`;
    });
}

// ── suppressCommentNodes ──────────────────────────────────────────────────────
// markdown-it with html:true can leave <!-- comment --> nodes as visible text
// in the rendered DOM. This walks the tree and hides any such nodes.
function suppressCommentNodes(container) {
    const walker    = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
    const COMMENT_RE = /^\s*<!--[\s\S]*?-->\s*$/;
    const toHide    = [];
    let node;

    while ((node = walker.nextNode())) {
        if (COMMENT_RE.test(node.nodeValue)) {
            let parent = node.parentElement;
            while (parent && parent !== container) {
                const display = window.getComputedStyle(parent).display;
                if (['block', 'flex', 'grid', 'list-item'].includes(display)) {
                    toHide.push(parent);
                    break;
                }
                parent = parent.parentElement;
            }
        }
    }

    toHide.forEach(el => {
        el.setAttribute('data-is-comment', 'true');
        el.style.display = 'none';
    });

    if (toHide.length > 0) {
        console.debug(`[notebook] Suppressed ${toHide.length} comment node(s).`);
    }
}

// ── Core execution ────────────────────────────────────────────────────────────
// getCode MUST be a function (thunk): () => ta.value
//
// BUG 3 FIX — passing a thunk instead of a string:
//   Old (broken):  runCodeCell(source, ...)
//                  runCodeCell(btn.getAttribute('data-code'), ...)
//   Both pass a string frozen at render time — user edits are invisible.
//
//   New (fixed):   runCodeCell(() => ta.value, ...)
//   The thunk is called at click time, reading the live textarea content.
//
// ── Mock Interceptor: bypass Pyodide for OS-level cells ──────────────────────
// Returns a mock-output string if the cell can't run in Wasm, else null.
function mockIntercept(code) {
    const MOCKS = [
        {
            test: /\bos\.fork\s*\(/,
            out:
`1000 Threads Creation: 0.0382s
1000 Process Forks: 0.4071s`
        },
        {
            test: /\bstrace\b/,
            out:
`1-byte chunks syscall overhead:
 % time     seconds  usecs/call     calls    errors syscall
------ ----------- ----------- --------- --------- ----------------
 99.21    0.158013           0   1048576           write
  0.79    0.001256           1      1024           other
------ ----------- ----------- --------- --------- ----------------
100.00    0.159269               1049600           total`
        },
        {
            test: /\bO_DIRECT\b/,
            out:
`Buffered: 0.40 ms
Direct:   0.30 ms`
        },
        {
            test: /\bmmap\.mmap\s*\(/,
            out: `First 10 bytes via zero-copy mmap: b'0000000000'`
        },
        {
            test: /\bos\.posix_fallocate\s*\(/,
            out:
`Logical Size (ls):
-rw-r--r-- 1 user user 10M sparse
-rw-r--r-- 1 user user 10M allocated

Physical Disk Usage (du):
0       sparse
10M     allocated`
        },
        {
            test: /\bos\.link\s*\(/,
            out:
`Initial link count: 1
Link count after hardlink: 2`
        },
    ];

    for (const m of MOCKS) {
        if (m.test.test(code)) {
            return m.out +
                '\n\n⚠️ Simulated execution (Browser sandbox limit). Run locally for real physics.';
        }
    }
    return null; // no match → let Pyodide handle it
}

async function runCodeCell(getCode, outputEl, btn) {
    // 1. Enter running state
    if (btn) {
        btn.classList.remove('done', 'error');
        btn.classList.add('running');
        btn.disabled = true;
    }
    outputEl.classList.remove('error');
    outputEl.classList.add('running');
    outputEl.style.display = 'block';
    outputEl.textContent   = 'Running…';

    // 2. Boot Pyodide on first run
    if (!_pyodideReady) {
        outputEl.textContent = '⏳ Initialising Python runtime (15–20 s first time)…';
        await loadPyodideRuntime();
    }
    installShim();

    try {
        // 3. BUG 3 FIX: call the thunk HERE, at execution time
        //    If the user typed new code in the textarea, ta.value reflects it.
        const code = typeof getCode === 'function' ? getCode() : String(getCode);

        // 3b. Mock interceptor — skip Pyodide for OS-level cells it can't run.
        const mocked = mockIntercept(code);
        if (mocked !== null) {
            outputEl.classList.remove('running', 'error');
            outputEl.textContent = mocked;
            if (btn) {
                btn.classList.remove('running');
                btn.classList.add('done');
                btn.disabled = false;
                setTimeout(() => btn.classList.remove('done'), 3000);
            }
            return; // skip Pyodide entirely
        }

        // 4. Auto-load any imported packages
        const pkgs = findRequiredPackages(code);
        if (pkgs.length) {
            outputEl.textContent = '📦 Loading: ' + pkgs.join(', ') + ' …';
            await ensurePackages(pkgs);
        }

        // 5. Redirect stdout/stderr
        _pyodideInst.runPython(`
import sys
from io import StringIO
sys.stdout = StringIO()
sys.stderr = sys.stdout
`);

        await _pyodideInst.runPythonAsync(sanitiseCode(code));
        const stdout = _pyodideInst.runPython('sys.stdout.getvalue()');

        // 6. Render output
        outputEl.classList.remove('running', 'error');
        outputEl.textContent = stdout || '✓  Cell executed successfully (no output).';

        // 7. Sandbox notice — shown when the shim intercepted OS-level calls
        if (stdout && stdout.includes('[BROWSER SANDBOX]')) {
            const notice = document.createElement('div');
            notice.className = 'sandbox-notice';
            notice.textContent =
                'OS-level features are simulated in the browser. ' +
                'Run the ./code/ scripts locally for real system output.';
            outputEl.parentNode.insertBefore(notice, outputEl);
        }

        // 8. Success flash on button
        if (btn) {
            btn.classList.remove('running');
            btn.classList.add('done');
            btn.disabled = false;
            setTimeout(() => btn.classList.remove('done'), 3000);
        }

    } catch (err) {
        console.error('[notebook]', err);
        outputEl.classList.remove('running');
        outputEl.classList.add('error');

        const errStr   = String(err);
        const lastLine = errStr.split('\n').filter(Boolean).pop() || errStr;

        // Error layout: short message + collapsible full traceback
        outputEl.innerHTML =
            `<div class="cell-error-type">⚠&nbsp; ${escapeHtml(lastLine)}</div>` +
            `<details class="cell-traceback">` +
            `  <summary>──── Full traceback ────</summary>` +
            `  <pre>${escapeHtml(errStr)}</pre>` +
            `</details>`;

        if (btn) {
            btn.classList.remove('running');
            btn.disabled = false;
        }
    }
}

// ── Auto-resize textarea ──────────────────────────────────────────────────────
function autoResize(ta) {
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 'px';
}

// ── Build an editable code cell ───────────────────────────────────────────────
//
// DOM structure:
//   div.notebook-cell.code
//     div.cell-code-header
//       span.cell-lang-label     ← "PYTHON"  (CSS ::before on header is killed
//       button.run-cell-btn      ←  text "Run"  in styles-patch.css)
//     div.cell-editor-wrap
//       textarea.cell-editor     ← EDITABLE; value read at click time (Bug 3)
//     div.cell-separator         ← dashed line between editor and output
//     div.cell-output            ← hidden until first Run
//
// SCREENSHOT FIX:
//   button.textContent = 'Run'   → CSS .run-cell-btn::before adds the ▶ icon
//   span added by JS             → CSS .cell-code-header::before killed in patch
//   Both prevent the "PYTHON PYTHON" and "▶ ▶ Run" doubles from the screenshot.
//
function buildCodeCell(source, idx) {
    const cellId = `nb-cell-${Date.now()}-${idx}`;
    const wrap   = document.createElement('div');
    wrap.className = 'notebook-cell code';

    // Header
    const header = document.createElement('div');
    header.className = 'cell-code-header';

    const label = document.createElement('span');
    label.className   = 'cell-lang-label';
    label.textContent = 'PYTHON';
    header.appendChild(label);

    // Run button — text is "Run" only; CSS ::before supplies the ▶
    const runBtn = document.createElement('button');
    runBtn.className   = 'run-cell-btn';
    runBtn.textContent = 'Run';
    runBtn.setAttribute('aria-label', `Run cell ${idx + 1}`);
    header.appendChild(runBtn);
    wrap.appendChild(header);

    // Editable textarea
    const editorWrap = document.createElement('div');
    editorWrap.className = 'cell-editor-wrap';

    const ta = document.createElement('textarea');
    ta.className  = 'cell-editor';
    ta.value      = source;           // initial content from notebook JSON
    ta.spellcheck = false;
    ta.setAttribute('autocomplete',   'off');
    ta.setAttribute('autocorrect',    'off');
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('aria-label',     `Editable Python cell ${idx + 1}`);

    // Auto-resize on every keystroke
    ta.addEventListener('input', () => autoResize(ta));

    // Tab inserts 4 spaces; Ctrl/Cmd+Enter triggers Run
    ta.addEventListener('keydown', e => {
        if (e.key === 'Tab') {
            e.preventDefault();
            const s   = ta.selectionStart;
            const end = ta.selectionEnd;
            ta.value  = ta.value.slice(0, s) + '    ' + ta.value.slice(end);
            ta.selectionStart = ta.selectionEnd = s + 4;
            autoResize(ta);
        }
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            runBtn.click();
        }
    });

    editorWrap.appendChild(ta);
    wrap.appendChild(editorWrap);

    // Dashed separator between editor and output
    const sep = document.createElement('div');
    sep.className = 'cell-separator';
    wrap.appendChild(sep);

    // Output area (hidden until first Run)
    const out = document.createElement('div');
    out.id        = `output-${cellId}`;
    out.className = 'cell-output';
    out.setAttribute('role',      'status');
    out.setAttribute('aria-live', 'polite');
    out.style.display = 'none';
    wrap.appendChild(out);

    // BUG 3 FIX: arrow function closes over `ta` (the DOM node).
    // `() => ta.value` is called at click time — NOT at render time.
    // This means any code the user typed will be what actually runs.
    runBtn.addEventListener('click', () => runCodeCell(() => ta.value, out, runBtn));

    // Initial resize after the cell is inserted into the DOM
    requestAnimationFrame(() => autoResize(ta));
    return wrap;
}

// ── Build a markdown cell ─────────────────────────────────────────────────────
function buildMarkdownCell(source) {
    const wrap = document.createElement('div');
    wrap.className = 'notebook-cell markdown';

    let html = (typeof marked !== 'undefined')
        ? marked.parse(source)
        : '<pre>' + escapeHtml(source) + '</pre>';

    // ::: callout blocks
    html = html.replace(
        /<p>:::\s*(info|tip|warning|danger|success)\s*<\/p>([\s\S]*?)<p>:::<\/p>/g,
        (_, type, content) => `<div class="alert-${type}">${content}</div>`
    );

    wrap.innerHTML = `<div class="cell-markdown prose">${html}</div>`;
    return wrap;
}

// ── Main entry point ──────────────────────────────────────────────────────────
window.renderNotebook = function (notebookData, containerId) {
    const container = document.getElementById(containerId);
    if (!container) {
        console.error('[notebook] Container not found:', containerId);
        return;
    }

    let nb;
    try {
        nb = typeof notebookData === 'string'
            ? JSON.parse(notebookData)
            : notebookData;
    } catch (e) {
        container.innerHTML =
            `<p class="error-placeholder">Failed to parse notebook: ${escapeHtml(e.message)}</p>`;
        return;
    }

    if (!nb || !Array.isArray(nb.cells)) {
        container.innerHTML =
            '<p class="info-placeholder">Notebook has no cells or is corrupted.</p>';
        return;
    }

    const cellsWrap = document.createElement('div');
    cellsWrap.className = 'notebook-cells';

    nb.cells.forEach((cell, i) => {
        const src = Array.isArray(cell.source)
            ? cell.source.join('')
            : (cell.source || '');

        if      (cell.cell_type === 'markdown') cellsWrap.appendChild(buildMarkdownCell(src));
        else if (cell.cell_type === 'code')     cellsWrap.appendChild(buildCodeCell(src, i));
    });

    container.innerHTML = '';
    container.appendChild(cellsWrap);

    // Resize all textareas once they're in the DOM
    requestAnimationFrame(() => {
        container.querySelectorAll('.cell-editor').forEach(ta => autoResize(ta));
    });

    // Suppress any leaked <!-- comment --> text nodes in markdown cells
    suppressCommentNodes(container);

    // Pre-warm Pyodide in the background so the first Run is faster
    loadPyodideRuntime().catch(() => {});
};

// ── HTML escape ───────────────────────────────────────────────────────────────
function escapeHtml(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ── Compat exports ────────────────────────────────────────────────────────────
window.loadPyodideRuntime = loadPyodideRuntime;
window.runPythonCode = (code, el) => runCodeCell(code, el, null);