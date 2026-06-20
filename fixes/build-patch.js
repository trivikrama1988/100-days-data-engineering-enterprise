/**
 * build-patch.js
 * ──────────────────────────────────────────────────────────────────────────
 * Drop-in replacements for two functions in build.js:
 *
 *   1.  renderMarkdownFile()  — now strips HTML comments, normalises
 *       mermaid source-hint comments, and sanitises errant raw tags.
 *
 *   2.  postProcessHtml()     — a new pipeline step applied to every
 *       rendered section before it is injected into the template.
 *
 * Integration: copy these two functions into build.js, replacing the
 * existing renderMarkdownFile definition, and call postProcessHtml()
 * on every rendered string before the template replacement step.
 *
 * Example in build.js:
 *   let htmlContent = postProcessHtml(renderMarkdownFile(readmePath));
 * ──────────────────────────────────────────────────────────────────────────
 */

const fs   = require('fs');
const path = require('path');
const fm   = require('front-matter');

// ── Re-use the existing MarkdownIt instance from build.js ──────────────────
// (Do not re-declare md here; reference the one already created in build.js)

/**
 * renderMarkdownFile
 * ──────────────────
 * Renders a Markdown file to HTML, then runs a post-processing pipeline
 * that strips HTML comment leakage, sanitises Mermaid hints, and
 * fixes any broken <code> tags produced by the original regex.
 *
 * @param {string} filePath        - Absolute path to the .md file
 * @param {string} placeholderText - Text to show when file is absent
 * @returns {string}               - Clean, safe HTML
 */
function renderMarkdownFile(filePath, placeholderText = 'No content available.') {
    if (!fs.existsSync(filePath)) {
        return `<p class="info-placeholder">${placeholderText}</p>`;
    }

    try {
        const raw  = fs.readFileSync(filePath, 'utf-8')
            .replace(/^\uFEFF/, '')   // Strip BOM
            .trimStart();

        const { body } = fm(raw);
        let rendered = md.render(body);

        // ── Post-processing pipeline ───────────────────────────────────────
        rendered = postProcessHtml(rendered);

        return rendered;
    } catch (err) {
        console.warn(`  Error rendering ${filePath}: ${err.message}`);
        return `<p class="error-placeholder">Error loading content.</p>`;
    }
}


/**
 * postProcessHtml
 * ───────────────
 * A pure-string HTML cleaning pipeline applied after markdown-it renders.
 * Each transformation is labelled with the bug it fixes.
 *
 * @param {string} html - Raw HTML from markdown-it
 * @returns {string}    - Sanitised HTML
 */
function postProcessHtml(html) {
    if (!html || typeof html !== 'string') return html;

    // ── Fix 1: Strip HTML comment nodes that leaked through as text ────────
    // markdown-it with html:false converts  <!-- foo -->  to a text node
    // wrapped in a <p>.  We remove the entire paragraph if its text content
    // is purely an HTML comment pattern.
    //
    // Pattern: <p> optionally containing whitespace + comment text </p>
    html = html.replace(
        /<p>\s*&lt;!--[\s\S]*?--&gt;\s*<\/p>/g,
        '<!-- [comment stripped by build] -->'
    );

    // Also strip the raw (non-entity-encoded) form that some md parsers emit:
    html = html.replace(
        /<p>\s*<!--[\s\S]*?-->\s*<\/p>/g,
        ''
    );

    // Strip inline comments that ended up outside of <p> tags
    html = html.replace(/<!--[\s\S]*?-->/g, '');

    // ── Fix 2: Mermaid source-hint paragraphs ──────────────────────────────
    // Lines like  <!-- Source mermaid available at ./diagrams/foo.mermaid -->
    // become visible text after the strip above. Any <p> whose only content
    // references a mermaid file path or is a comment is removed.
    html = html.replace(
        /<p>\s*(?:&lt;!--|<!--)[^>]*\.mermaid[^>]*(?:--&gt;|-->)\s*<\/p>/gi,
        ''
    );

    // ── Fix 3: The broken <code></code> regex from original build.js ───────
    // Original code had:  rendered.replace(/<code>(?![\s\S]*?<\/code>)/gs, ...)
    // which produced empty <code></code> tombstones throughout the HTML.
    // Remove any empty code elements (they add no value and confuse screen readers).
    html = html.replace(/<code>\s*<\/code>/g, '');
    html = html.replace(/<pre><code>\s*<\/code><\/pre>/g, '');

    // ── Fix 4: Normalise Mermaid fenced blocks ─────────────────────────────
    // Ensure mermaid blocks have exactly one class and are not double-wrapped.
    html = html.replace(/<pre class="mermaid"><pre class="mermaid">/g, '<pre class="mermaid">');
    html = html.replace(/<\/pre>\s*<\/pre>/g, '</pre>');

    // ── Fix 5: Wrap bare <img> tags in a figure for consistent styling ─────
    // An <img> sitting directly inside a <p> gets wrapped; this prevents
    // the image from inheriting paragraph max-width: 72ch.
    html = html.replace(
        /<p>(\s*<img\s[^>]+>\s*)<\/p>/g,
        '<figure class="diagram-figure">$1</figure>'
    );

    // ── Fix 6: Add loading="lazy" to all images (performance) ────────────
    html = html.replace(
        /<img(?![^>]*loading=)/g,
        '<img loading="lazy"'
    );

    return html;
}


// ── Export for use in build.js ─────────────────────────────────────────────
// If build.js uses CommonJS modules:
if (typeof module !== 'undefined') {
    module.exports = { renderMarkdownFile, postProcessHtml };
}
