/**
 * notebook-patch.js
 * ──────────────────────────────────────────────────────────────────────────
 * Patches to notebook.js that fix:
 *   1. Run button state machine (idle → running → done/error)
 *   2. Browser-side comment text node suppression
 *   3. Cell output clear + class toggling
 *   4. Sandbox notice injection when Pyodide reports a kernel-level mock
 *
 * Integration: Merge these functions into notebook.js, replacing
 * `runCodeCell` and the renderNotebook code cell branch.
 * ──────────────────────────────────────────────────────────────────────────
 */

/**
 * Improved runCodeCell — manages button state and output styling.
 *
 * @param {string}      code          - Python source to execute
 * @param {HTMLElement} outputElement - The .cell-output div
 * @param {HTMLElement} btn           - The .run-cell-btn button
 */
async function runCodeCell(code, outputElement, btn) {
    // ── 1. Set running state ──────────────────────────────────────────────
    if (btn) {
        btn.classList.remove('done', 'error');
        btn.classList.add('running');
        btn.disabled = true;
    }
    outputElement.classList.remove('error', 'running');
    outputElement.classList.add('running');
    outputElement.innerText = 'Running…';

    // ── 2. Ensure Pyodide is loaded ───────────────────────────────────────
    if (!pyodideReady) {
        outputElement.innerText = '⏳ Initialising Python runtime (15–20 s first time)…';
        await loadPyodide();
    }

    try {
        // ── 3. Load packages ──────────────────────────────────────────────
        const required = findRequiredPackages(code);
        if (required.length) {
            outputElement.innerText = `📦 Loading packages: ${required.join(', ')} …`;
            await loadPackages(required);
        }

        // ── 4. Capture stdout ─────────────────────────────────────────────
        pyodideInstance.runPython(`
import sys
from io import StringIO
sys.stdout = StringIO()
sys.stderr = sys.stdout
`);

        await pyodideInstance.runPythonAsync(code);
        const stdout = pyodideInstance.runPython('sys.stdout.getvalue()');

        // ── 5. Render output ──────────────────────────────────────────────
        outputElement.classList.remove('running', 'error');
        outputElement.innerText = stdout || '✓  Cell executed successfully (no output).';

        // Detect sandbox notice from pyodide_compat.py and add CSS class
        if (stdout && stdout.includes('PYODIDE BROWSER SANDBOX')) {
            outputElement.classList.add('sandbox-mode');
            // Inject a styled notice above the raw text
            const notice = document.createElement('div');
            notice.className = 'sandbox-notice';
            notice.textContent =
                'OS-level kernel features are simulated. See output below for ' +
                'expected real-Linux results. Run ./code/ scripts locally for live data.';
            outputElement.parentNode.insertBefore(notice, outputElement);
        }

        // ── 6. Success button state ───────────────────────────────────────
        if (btn) {
            btn.classList.remove('running');
            btn.classList.add('done');
            btn.disabled = false;
            // Reset after 3 s
            setTimeout(() => btn.classList.remove('done'), 3000);
        }

    } catch (err) {
        // ── 7. Error state ────────────────────────────────────────────────
        console.error('Python execution error:', err);

        outputElement.classList.remove('running');
        outputElement.classList.add('error');

        // Parse traceback for a friendlier message
        const errStr = String(err);
        const lines = errStr.split('\n');
        const lastLine = lines[lines.length - 1] || errStr;

        outputElement.innerText =
            `⚠  ${lastLine}\n\n` +
            `──── Full traceback ────\n${errStr}`;

        if (btn) {
            btn.classList.remove('running');
            btn.disabled = false;
        }
    }
}

/**
 * suppressCommentNodes
 * ─────────────────────
 * Browser-side safety net for HTML comment text that leaked past the
 * build.js post-processor.  Runs once after renderNotebook() completes.
 *
 * Walks all text nodes in `container` and hides any <p> whose text
 * begins with the comment pattern  <!-- ... -->
 *
 * @param {HTMLElement} container
 */
function suppressCommentNodes(container) {
    const walker = document.createTreeWalker(
        container,
        NodeFilter.SHOW_TEXT,
        null
    );

    const COMMENT_RE = /^\s*<!--[\s\S]*?-->\s*$/;
    const nodesToHide = [];

    let node;
    while ((node = walker.nextNode())) {
        if (COMMENT_RE.test(node.nodeValue)) {
            // Walk up to the nearest block element and hide it
            let parent = node.parentElement;
            while (parent && parent !== container) {
                const display = window.getComputedStyle(parent).display;
                if (['block', 'flex', 'grid', 'list-item'].includes(display)) {
                    nodesToHide.push(parent);
                    break;
                }
                parent = parent.parentElement;
            }
        }
    }

    nodesToHide.forEach(el => {
        el.setAttribute('data-is-comment', 'true');
        el.style.display = 'none';
    });

    if (nodesToHide.length > 0) {
        console.debug(`[notebook] Suppressed ${nodesToHide.length} comment text node(s).`);
    }
}


/**
 * Patched renderNotebook — replaces the code-cell branch in notebook.js
 * to wire up the new runCodeCell signature and call suppressCommentNodes.
 */
window.renderNotebook = function (notebookData, containerId) {
    const container = document.getElementById(containerId);
    if (!container) {
        console.error('Notebook container not found:', containerId);
        return;
    }

    let notebook;
    try {
        notebook = typeof notebookData === 'string'
            ? JSON.parse(notebookData)
            : notebookData;
    } catch (e) {
        container.innerHTML = `<p class="error">Failed to parse notebook: ${e.message}</p>`;
        return;
    }

    if (!notebook || !Array.isArray(notebook.cells)) {
        container.innerHTML = '<p class="error">Notebook has no cells or is corrupted.</p>';
        return;
    }

    const cellsDiv = document.createElement('div');
    cellsDiv.className = 'notebook-cells';

    notebook.cells.forEach((cell, i) => {
        const cellDiv = document.createElement('div');
        cellDiv.className = `notebook-cell ${cell.cell_type}`;

        if (cell.cell_type === 'markdown') {
            // ── Markdown cell ─────────────────────────────────────────────
            const source = Array.isArray(cell.source)
                ? cell.source.join('')
                : (cell.source || '');

            let html = marked.parse(source);

            // Convert :::type ... ::: callout blocks
            html = html.replace(
                /<p>:::\s*(info|tip|warning|danger|success)\s*<\/p>([\s\S]*?)<p>:::<\/p>/g,
                (_, type, content) => `<div class="alert-${type}">${content}</div>`
            );

            cellDiv.innerHTML = `<div class="cell-markdown">${html}</div>`;

        } else if (cell.cell_type === 'code') {
            // ── Code cell ─────────────────────────────────────────────────
            const source = Array.isArray(cell.source)
                ? cell.source.join('')
                : (cell.source || '');

            const cellId  = `cell-${Date.now()}-${i}`;
            const escapedSource = escapeHtml(source);

            cellDiv.innerHTML = `
                <div class="cell-code-header">
                    <button class="run-cell-btn"
                            data-cell-id="${cellId}"
                            aria-label="Run cell ${i + 1}">Run</button>
                </div>
                <pre><code class="language-python">${escapedSource}</code></pre>
                <div id="output-${cellId}" class="cell-output" role="status" aria-live="polite"></div>
            `;

            // Wire up button with new state-aware runCodeCell
            const btn       = cellDiv.querySelector('.run-cell-btn');
            const outputDiv = cellDiv.querySelector(`#output-${cellId}`);

            btn.addEventListener('click', () => {
                runCodeCell(source, outputDiv, btn);
            });

            // Syntax highlight
            requestAnimationFrame(() => {
                if (typeof hljs !== 'undefined') {
                    const codeEl = cellDiv.querySelector('code');
                    if (codeEl) hljs.highlightElement(codeEl);
                }
            });
        }

        cellsDiv.appendChild(cellDiv);
    });

    container.innerHTML = '';
    container.appendChild(cellsDiv);

    // ── Browser-side comment suppression ───────────────────────────────────
    suppressCommentNodes(container);
};


// ── Utility ────────────────────────────────────────────────────────────────
function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
