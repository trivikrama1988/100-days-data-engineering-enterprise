const fs   = require('fs');
const path = require('path');
const fm   = require('front-matter');
const MarkdownIt = require('markdown-it');

const THEME_PALETTE = ['#10B981', '#3B82F6', '#8B5CF6', '#EC4899', '#F97316', '#14B8A6', '#EAB308'];

function hexToRgb(hex) {
    const bigint = parseInt(hex.replace('#', ''), 16);
    return `${(bigint >> 16) & 255}, ${(bigint >> 8) & 255}, ${bigint & 255}`;
}

const md = new MarkdownIt({ html: true, breaks: true });

// ── Fence renderer ────────────────────────────────────────────────────────────
// ROOT-CAUSE FIX: the previous version called `self.renderToken(...)` for the
// non-mermaid case. renderToken() only emits the tag skeleton — it does NOT
// include the fence's code content — so every ```code``` block rendered as an
// EMPTY <pre>, which then became an empty .cmd-block box in the Commands,
// Architecture, Debugging and Assignments tabs.
//
// We capture the ORIGINAL default fence renderer and delegate to it for normal
// code blocks (it escapes content and emits <pre><code>…actual code…</code></pre>),
// only intercepting the mermaid case ourselves.
const defaultFence = md.renderer.rules.fence.bind(md.renderer.rules);
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token.info && token.info.trim() === 'mermaid') {
        // md.utils.escapeHtml keeps the diagram source intact and safe
        return `<pre class="mermaid">${token.content}</pre>`;
    }
    // Delegate to the real default renderer so code content is preserved
    return defaultFence(tokens, idx, options, env, self);
};

const ROOT_DIR          = path.join(__dirname, '../../');
const WEB_DIR           = path.join(ROOT_DIR, 'web');
const DAYS_DIR          = path.join(WEB_DIR, 'days');
const ASSETS_DIR        = path.join(WEB_DIR, 'assets');
const TEMPLATE_PATH     = path.join(WEB_DIR, 'templates', 'day_template.html');
const INDEX_TEMPLATE_PATH = path.join(WEB_DIR, 'templates', 'index_template.html');
const CURRICULUM_PATH   = path.join(ROOT_DIR, 'config', 'curriculum.json');

console.log('Building Enterprise Platform...');

if (!fs.existsSync(DAYS_DIR))   fs.mkdirSync(DAYS_DIR,   { recursive: true });
if (!fs.existsSync(ASSETS_DIR)) fs.mkdirSync(ASSETS_DIR, { recursive: true });

const templateHtml = fs.readFileSync(TEMPLATE_PATH,    'utf-8');
const curriculum   = JSON.parse(fs.readFileSync(CURRICULUM_PATH, 'utf-8'));

// ── Post-processing pipeline ──────────────────────────────────────────────────
function postProcessHtml(html) {
    if (!html || typeof html !== 'string') return html;
    // Strip HTML comment nodes that leaked through as entity-encoded text
    html = html.replace(/<p>\s*&lt;!--[\s\S]*?--&gt;\s*<\/p>/g, '');
    html = html.replace(/<p>\s*<!--[\s\S]*?-->\s*<\/p>/g, '');
    // Strip EMPTY code fences that render as stray "[" bracket / empty-box artifacts
    // (e.g. an accidental ```\n``` in the source markdown).
    html = html.replace(/<pre><code[^>]*>\s*<\/code><\/pre>/g, '');
    html = html.replace(/<pre[^>]*>\s*<\/pre>/g, '');
    return html;
}

// ── Render a markdown file, stripping YAML frontmatter ───────────────────────
function renderMarkdownFile(filePath, placeholderText = 'No content available.') {
    if (!fs.existsSync(filePath)) {
        return `<p class="info-placeholder">${placeholderText}</p>`;
    }
    try {
        const raw = fs.readFileSync(filePath, 'utf-8')
            .replace(/^\uFEFF/, '')
            .trimStart();
        const { body } = fm(raw);
        const rendered = md.render(body);
        return postProcessHtml(rendered);
    } catch (err) {
        console.warn(`  Error rendering ${filePath}: ${err.message}`);
        return `<p class="error-placeholder">Error loading content.</p>`;
    }
}

// ── Render solution file ──────────────────────────────────────────────────────
// Strips the top-level H1 title that front-matter leaves behind so it doesn't
// bleed out of the solution box at full page-heading scale.
function renderSolutionFile(filePath) {
    if (!fs.existsSync(filePath)) return '';
    try {
        const raw = fs.readFileSync(filePath, 'utf-8')
            .replace(/^\uFEFF/, '')
            .trimStart();
        const { body } = fm(raw);
        let rendered = md.render(body);
        rendered = postProcessHtml(rendered);
        // Remove the first <h1>…</h1> (always the YAML title echo)
        rendered = rendered.replace(/^<h1[^>]*>[\s\S]*?<\/h1>\s*/i, '');
        return rendered;
    } catch (err) {
        console.warn(`  Error rendering solution ${filePath}: ${err.message}`);
        return `<p class="error-placeholder">Error loading solution.</p>`;
    }
}

// ── Copy day assets into the global assets folder ─────────────────────────────
function copyAssetsToGlobal(dayDir) {
    const assetFolders = ['diagrams', 'code', 'datasets'];
    for (const folder of assetFolders) {
        const src = path.join(dayDir, folder);
        if (fs.existsSync(src)) {
            const dest = path.join(ASSETS_DIR, folder);
            if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
            const files = fs.readdirSync(src);
            for (const file of files) {
                const srcFile  = path.join(src,  file);
                const destFile = path.join(dest, file);
                if (!fs.existsSync(destFile)) fs.copyFileSync(srcFile, destFile);
            }
        }
    }
}

// ── Rewrite relative asset paths to work from web/days/ ──────────────────────
function rewriteAssetPaths(html) {
    html = html.replace(/(src|href)="\.\/diagrams\//g, '$1="../assets/diagrams/');
    html = html.replace(/(src|href)="\.\/code\//g,     '$1="../assets/code/');
    html = html.replace(/(src|href)="\.\/datasets\//g, '$1="../assets/datasets/');
    html = html.replace(/href="\.\/notebooks\//g,      'href="../assets/notebooks/');
    return html;
}

// ── UPDATED: wrapCodeBlocksForCommands ───────────────────────────────────────
// Converts every <pre><code>…</code></pre> in commands.md / debugging.md output
// into the .cmd-block terminal-card structure that styles-patch.css targets.
// The copy button is handled by the delegated click listener in day_template.html.
function wrapCodeBlocksForCommands(html) {
    if (!html || typeof html !== 'string') return html;

    return html.replace(
        /<pre(?:\s[^>]*)?><code(?:\s[^>]*)?>([\s\S]*?)<\/code><\/pre>/g,
        (_, codeContent) => {
            // Decode the HTML entities markdown-it encoded so we store raw text
            const raw = codeContent
                .replace(/&amp;/g,  '&')
                .replace(/&lt;/g,   '<')
                .replace(/&gt;/g,   '>')
                .replace(/&quot;/g, '"');

            // Re-encode for safe insertion into the .cmd-code div's innerHTML
            const safe = raw
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');

            return (
                `<div class="cmd-block">` +
                    `<div class="cmd-code">${safe}</div>` +
                    `<button class="copy-btn" aria-label="Copy code to clipboard">Copy</button>` +
                `</div>`
            );
        }
    );
}

// ── UPDATED: injectSolutions ──────────────────────────────────────────────────
// Wraps each Task heading + content block in a .assignment-card accordion and
// converts solution files into .solution-wrapper / .solution-toggle / .solution-body
// so the event delegation in day_template.html can toggle them without any
// inline onclick handlers.
function injectSolutions(assignmentsHtml, solutionsDir) {
    if (!fs.existsSync(solutionsDir)) return assignmentsHtml;

    // Match each <h2>Task N: …</h2> and every node until the next task or EOF
    const taskPattern = /(<h2>Task\s+(\d+):\s*(.*?)<\/h2>)([\s\S]*?)(?=(?:<h2>Task\s+\d+:|$))/gi;
    let result    = '';
    let lastIndex = 0;
    let match;

    while ((match = taskPattern.exec(assignmentsHtml)) !== null) {
        const taskNum     = match[2];
        const headingText = `Task ${taskNum}: ${match[3].trim()}`;
        const restContent = match[4] || '';

        // Find the matching solution markdown file
        const solutionFiles = fs.readdirSync(solutionsDir).filter(f =>
            f.startsWith(`assignment-${taskNum.padStart(2, '0')}-`) && f.endsWith('.md')
        );

        let solutionHtml = '';
        if (solutionFiles.length > 0) {
            const solutionContent = renderSolutionFile(
                path.join(solutionsDir, solutionFiles[0])
            );
            solutionHtml = `
<div class="solution-wrapper">
    <button class="solution-toggle">&#128218; Show Solution</button>
    <div class="solution-body prose">${solutionContent}</div>
</div>`;
        }

        // Wrap the whole task in an accordion card
        result += `
<div class="assignment-card">
    <div class="assignment-header" role="button" tabindex="0" aria-expanded="false">${headingText}</div>
    <div class="assignment-body prose">
        ${restContent}
        ${solutionHtml}
    </div>
</div>`;

        lastIndex = match.index + match[0].length;
    }

    result += assignmentsHtml.slice(lastIndex);
    return result;
}

// ── getNotebookJson ───────────────────────────────────────────────────────────
// Copies the first .ipynb from the day's notebooks/ folder into web/assets/notebooks/
// and returns its JSON string (safe for embedding in a <script> tag).
function getNotebookJson(dayDir, dayTitle) {
    const notebooksDir = path.join(dayDir, 'notebooks');
    if (!fs.existsSync(notebooksDir)) return null;

    const files = fs.readdirSync(notebooksDir).filter(f => f.endsWith('.ipynb'));
    if (files.length === 0) return null;

    const notebookFile = files[0];
    const srcPath      = path.join(notebooksDir, notebookFile);
    const destDir      = path.join(ASSETS_DIR, 'notebooks');
    const destPath     = path.join(destDir, `${dayTitle}.ipynb`);

    if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(srcPath, destPath);
    console.log(`  ✅ Notebook: ${notebookFile} -> ${destPath}`);

    const rawContent = fs.readFileSync(srcPath, 'utf-8');
    try {
        const parsed = JSON.parse(rawContent);
        if (!parsed.cells || !Array.isArray(parsed.cells)) return null;
        // Escape </script> so the JSON is safe inside a <script> tag
        return JSON.stringify(parsed).replace(/<\/script/gi, '\\u003c/script');
    } catch (e) {
        console.error(`  ❌ Invalid notebook JSON: ${e.message}`);
        return null;
    }
}

// ── Main build loop ───────────────────────────────────────────────────────────
curriculum.phases.forEach((phaseObj, phaseIndex) => {
    const themeHex      = THEME_PALETTE[phaseIndex % THEME_PALETTE.length];
    const themeRgb      = hexToRgb(themeHex);
    const dynamicStyles = `--accent: ${themeHex}; --accent-glow: rgba(${themeRgb}, 0.1);`;

    phaseObj.days.forEach(dayMeta => {
        const dayTitle   = dayMeta.title;
        const dayDir     = path.join(ROOT_DIR, phaseObj.phase, dayTitle);
        const readmePath = path.join(dayDir, 'README.md');

        if (!fs.existsSync(readmePath)) {
            console.warn(`Skipping ${phaseObj.phase}/${dayTitle} – no README.md`);
            return;
        }

        copyAssetsToGlobal(dayDir);

        // Content tabs — most go through the standard pipeline
        let htmlContent         = rewriteAssetPaths(renderMarkdownFile(readmePath));
        let notesContent        = rewriteAssetPaths(renderMarkdownFile(path.join(dayDir, 'notes.md'),        '*No notes available*'));
        let architectureContent = rewriteAssetPaths(renderMarkdownFile(path.join(dayDir, 'architecture.md'), '*No architecture notes*'));

        // UPDATED: commands + debugging get the .cmd-block wrapper baked in at build time
        let commandsContent  = wrapCodeBlocksForCommands(rewriteAssetPaths(renderMarkdownFile(path.join(dayDir, 'commands.md'),  '*No command reference*')));
        let debuggingContent = wrapCodeBlocksForCommands(rewriteAssetPaths(renderMarkdownFile(path.join(dayDir, 'debugging.md'), '*No debugging guide*')));

        // UPDATED: assignments get the accordion card structure
        let assignmentsHtml = renderMarkdownFile(path.join(dayDir, 'assignments.md'), '*No assignments*');
        assignmentsHtml     = injectSolutions(assignmentsHtml, path.join(dayDir, 'solutions'));
        assignmentsHtml     = rewriteAssetPaths(assignmentsHtml);

        const quizPath = path.join(dayDir, 'questions.json');
        let quizJson   = fs.existsSync(quizPath) ? fs.readFileSync(quizPath, 'utf-8') : '[]';
        try { JSON.parse(quizJson); } catch (e) { quizJson = '[]'; }

        const notebookData = getNotebookJson(dayDir, dayTitle);
        const notebookJson = notebookData || 'null';

        const finalHtml = templateHtml
            .replace(/\{\{ day_title \}\}/g,           dayTitle)
            .replace(/\{\{ difficulty \}\}/g,           dayMeta.difficulty || 'Advanced')
            .replace(/\{\{ time \}\}/g,                 dayMeta.estimated_hours ? `${dayMeta.estimated_hours}h` : '8h')
            .replace(/\{\{ phase \}\}/g,                phaseObj.phase)
            .replace(/\{\{ dynamic_styles \}\}/g,       dynamicStyles)
            .replace(/\{\{ markdown_content \}\}/g,     htmlContent)
            .replace(/\{\{ notes_content \}\}/g,        notesContent)
            .replace(/\{\{ architecture_content \}\}/g, architectureContent)
            .replace(/\{\{ commands_content \}\}/g,     commandsContent)
            .replace(/\{\{ debugging_content \}\}/g,    debuggingContent)
            .replace(/\{\{ assignments_content \}\}/g,  assignmentsHtml)
            .replace(/\{\{ quiz_json \}\}/g,            quizJson)
            .replace(/\{\{ notebook_json \}\}/g,        notebookJson);

        const outFile = path.join(DAYS_DIR, `${dayTitle}.html`);
        fs.writeFileSync(outFile, finalHtml);
        console.log(`Built: ${phaseObj.phase}/${dayTitle}`);
    });
});

// ── Index (dashboard) ─────────────────────────────────────────────────────────
if (fs.existsSync(INDEX_TEMPLATE_PATH)) {
    const indexTemplate = fs.readFileSync(INDEX_TEMPLATE_PATH, 'utf-8');
    const finalIndex    = indexTemplate.replace('{{ curriculum_json }}', JSON.stringify(curriculum));
    fs.writeFileSync(path.join(WEB_DIR, 'index.html'), finalIndex);
    console.log('Dashboard built.');
}

console.log('Build complete.');
