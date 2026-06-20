# Platform Fix Integration Guide
## 100 Days Data Engineering — UI/UX & Execution Audit Fixes

**Date:** June 2026 | **Patch version:** 2.1.0

---

## Files in This Patch

| File | Fixes | Where it goes |
|------|-------|---------------|
| `typography-fix.css` | Bug 1 — Heading size collapse, washed-out text, list indentation | Append to `web/css/styles.css` |
| `diagrams-fix.css`   | Bug 3 — Diagram borders, Mermaid padding, comment leakage CSS guard | Append to `web/css/styles.css` |
| `notebook-fix.css`   | Bug 4 — Glassmorphic Run button, premium code cells, distinct output area | Append to `web/css/styles.css` |
| `build-patch.js`     | Bug 3 — HTML comment strip in build pipeline, broken `<code>` fix | Merge functions into `web/scripts/build.js` |
| `notebook-patch.js`  | Bug 2+4 — Run button state machine, JS comment suppressor, cell output styling | Merge into `web/js/notebook.js` |
| `pyodide_compat.py`  | Bug 2 — Pyodide sandbox mocks for `resource`, `mmap`, `subprocess`, `fcntl`, `os.fork` | Copy to `phase-01-linux-databases-modeling/day-01-linux-basics/code/pyodide_compat.py` |

---

## Step-by-Step Integration

### Step 1 — CSS (5 minutes)

Open `web/css/styles.css` and at the very **bottom** of the file, append:

```
/* ======= PATCH 2.1.0 — Typography, Diagrams, Notebook ======= */
/* Contents of typography-fix.css */
/* Contents of diagrams-fix.css   */
/* Contents of notebook-fix.css   */
```

**Why append and not prepend?**  
The existing `styles.css` defines the CSS variables (`--text-primary`, `--font-sans` etc.) that the patch rules consume. The patch must load *after* the variable declarations to resolve correctly.

**Specificity note:** The patch uses `.content-body h1` (0,1,1 specificity) to beat the hljs external stylesheet's `body` rule (0,0,1). The surgical `!important` on heading color is required because `hljs` injects a `<style>` tag at runtime with higher source order, not higher specificity.

---

### Step 2 — build.js (10 minutes)

1. Open `web/scripts/build.js`.
2. Find the existing `renderMarkdownFile` function (around line 35).
3. **Replace it entirely** with the `renderMarkdownFile` from `build-patch.js`.
4. Add the new `postProcessHtml` function immediately below it.
5. Update every call site in the `phaseObj.days.forEach` loop:

```js
// BEFORE
let htmlContent = renderMarkdownFile(readmePath);

// AFTER
let htmlContent = postProcessHtml(renderMarkdownFile(readmePath));
```

Apply this to all 6 content sections: `htmlContent`, `notesContent`, `architectureContent`, `commandsContent`, `debuggingContent`, `assignmentsHtml`.

**What it fixes:**
- `<p>&lt;!-- Source mermaid available at ./diagrams/... --&gt;</p>` paragraphs are stripped.
- Empty `<code></code>` tombstones from the original broken regex are removed.
- Bare `<img>` tags are wrapped in `<figure class="diagram-figure">` for consistent styling.
- `loading="lazy"` is added to all images automatically.

---

### Step 3 — notebook.js (10 minutes)

1. Open `web/js/notebook.js`.
2. **Replace** the existing `runCodeCell` function with the version from `notebook-patch.js`.
3. **Replace** the existing `window.renderNotebook` function with the version from `notebook-patch.js`.
4. Add `suppressCommentNodes` as a new function (it is called inside `renderNotebook`).

**What it fixes:**
- Run button now transitions: idle (▶ Run) → running (⏸ pulse) → done (✓ green) → idle after 3 s.
- Cell output gets `.error` or `.running` class for themed styling.
- `suppressCommentNodes()` walks DOM text nodes after render and hides any that contain HTML comment patterns.
- Sandbox notice div is injected automatically when `pyodide_compat.py` prints its banner.

---

### Step 4 — Pyodide Compat Module (5 minutes)

Copy `pyodide_compat.py` to:
```
phase-01-linux-databases-modeling/day-01-linux-basics/code/pyodide_compat.py
```

Then update the **first code cell** of every Day 1 Jupyter notebook (`.ipynb`) to begin with:

```python
# ── Sandbox compatibility layer — always the first import ──────────────────
import sys, os, pathlib
sys.path.insert(0, str(pathlib.Path('/assets/code')))  # adjust to actual path
try:
    from pyodide_compat import install_mocks
    install_mocks()
except ImportError:
    print("✓  Running on real Linux kernel — all OS-level modules available.")
# ── Now safe to import kernel modules ────────────────────────────────────────
```

**Modules now safely importable in Pyodide after `install_mocks()`:**

| Module | Mock behaviour |
|--------|----------------|
| `resource` | Returns plausible `getrlimit` / `getrusage` values with educational output |
| `mmap` | Anonymous maps backed by `bytearray`; file-backed maps pass through |
| `fcntl` | Stubs `fcntl()` and `ioctl()` with educational output |
| `subprocess` | Intercepts `strace`, `iostat`, `fio`, `perf`; returns sample outputs; passes through Python-only commands |
| `os.fork` | Returns fake child PID; explains why threads are used instead in WASM |

---

### Step 5 — Rebuild & Verify

```bash
# Rebuild the static site
npm run build

# Quick smoke test — open in browser and check:
# 1. day-01-linux-basics.html → Architecture tab → headings should be sharp and dark
# 2. Architecture tab → Mermaid diagram should have a border and padding
# 3. Architecture tab → No "<!-- Source mermaid..." text visible anywhere
# 4. Notebook tab → Run a cell → button pulses, output area styled distinctly
# 5. Notebook tab → `import resource` → educational sandbox notice, no crash
```

---

## Cascade Diagram — How the Fixes Interact

```
User opens day page
       │
       ▼
styles.css loads (tokens defined)
       │
       ├── typography-fix.css  →  .content-body selectors override hljs body rule
       ├── diagrams-fix.css    →  img / .mermaid / .diagram-card styled uniformly
       └── notebook-fix.css    →  .notebook-cell / .run-cell-btn / .cell-output themed
       │
       ▼
build.js (at build time)
       │
       ├── renderMarkdownFile  →  markdown-it renders body
       └── postProcessHtml     →  strips comments, wraps images, removes empty code tags
       │
       ▼
notebook.js (at runtime in browser)
       │
       ├── renderNotebook      →  creates cells, wires Run buttons
       ├── suppressCommentNodes →  hides any leaked comment text nodes
       └── runCodeCell         →  manages button state, output classes
       │
       ▼
pyodide_compat.py (inside Pyodide runtime)
       │
       └── install_mocks()     →  injects sys.modules shims for kernel APIs
```

---

## Testing Checklist

- [ ] **Typography:** Open any day → Overview tab. All `h2` headings are ≤ 24px, dark, legible. Body text is `#111827` in Light mode, `#E6EDF3` in Dark.
- [ ] **Dark mode:** Toggle to Dark. All headings and paragraphs update correctly. No washed-out grays.
- [ ] **Diagram:** Open Architecture tab. Mermaid diagram has `1px` border, `8px` radius, centered.
- [ ] **No comment text:** `<!-- Source mermaid... -->` is invisible in all tabs.
- [ ] **Notebook loads:** Notebook tab renders with styled cells, "Python" label in toolbar.
- [ ] **Run button:** Click Run → button shows pulse animation. After execution → shows ✓ for 3 s.
- [ ] **Sandbox mock:** First cell runs `install_mocks()` → prints banner, not an error.
- [ ] **`import resource`:** No `ModuleNotFoundError`. Educational output prints instead.
- [ ] **`import subprocess; subprocess.run(['strace', ...])`:** Sample strace output printed, not a crash.
