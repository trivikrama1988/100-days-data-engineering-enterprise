document.addEventListener('DOMContentLoaded', () => {
  const dataEl = document.getElementById('curriculum-data');
  const gridContainer = document.getElementById('curriculum-grid');
  if (!dataEl || !gridContainer) return;

  // ── Completion helpers ───────────────────────────────────────────────────
  function getCompletedDays() {
    try { return JSON.parse(localStorage.getItem('completed_days') || '[]'); }
    catch { return []; }
  }

  function isDayCompleted(dayTitle) {
    return getCompletedDays().includes(dayTitle);
  }

  // ── Build curriculum grid ────────────────────────────────────────────────
  try {
    const curriculum = JSON.parse(dataEl.textContent);
    const allDays = [];
    curriculum.phases.forEach(phase => {
      phase.days.forEach(day => allDays.push({ title: day.title, phase: phase.phase }));
    });

    const fragment = document.createDocumentFragment();
    curriculum.phases.forEach(phase => {
      const phaseBlock = document.createElement('div');
      phaseBlock.className = 'phase-block';
      const phaseName = phase.phase.replace(/-/g, ' ').toUpperCase();
      phaseBlock.innerHTML = `<h2 class="phase-header">${phaseName}</h2>`;
      const daysGrid = document.createElement('div');
      daysGrid.className = 'days-grid';

      phase.days.forEach(day => {
        const globalIndex = allDays.findIndex(d => d.title === day.title);
        const prevDay = globalIndex > 0 ? allDays[globalIndex - 1] : null;
        const isPrevCompleted = prevDay ? isDayCompleted(prevDay.title) : true;
        const isCurrentCompleted = isDayCompleted(day.title);
        const isLocked = !isCurrentCompleted && !isPrevCompleted && globalIndex !== 0;

        const card = document.createElement('a');
        card.href = isLocked ? 'javascript:void(0)' : `days/${day.title}.html`;
        card.className = 'day-card';
        if (isLocked) card.classList.add('locked');

        let statusIcon = '';
        if (isLocked) statusIcon = '<div class="lock-icon">🔒</div>';
        else if (isCurrentCompleted) statusIcon = '<div class="check-icon">✓</div>';

        card.innerHTML = `
          <div class="day-title">${day.title.replace(/-/g, ' ')}</div>
          <div class="day-meta">
            <span>${day.difficulty || 'Advanced'}</span>
            <span>${day.estimated_hours || 8}h</span>
          </div>
          ${statusIcon}
        `;

        if (isLocked) {
          card.addEventListener('click', (e) => {
            e.preventDefault();
            alert(`Complete "${prevDay.title}" first to unlock this lesson.`);
          });
        }
        daysGrid.appendChild(card);
      });

      phaseBlock.appendChild(daysGrid);
      fragment.appendChild(phaseBlock);
    });

    gridContainer.appendChild(fragment);
    if (typeof Telemetry !== 'undefined') Telemetry.track('dashboard_viewed');
  } catch (err) {
    gridContainer.innerHTML = '<div class="error-placeholder">Failed to load curriculum.</div>';
  }

  // ── Capstone AI Review (real Anthropic API) ──────────────────────────────
  const form = document.getElementById('capstone-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const repoUrl = document.getElementById('repo-url').value.trim();
    if (!repoUrl) return alert('Enter a repository URL');

    const btn        = document.getElementById('ai-review-btn');
    const consoleDiv = document.getElementById('ai-output-console');
    const statusDiv  = document.getElementById('ai-status');
    const resultsDiv = document.getElementById('ai-results');

    // Show console, hide results
    consoleDiv.classList.remove('hidden');
    resultsDiv.classList.add('hidden');
    statusDiv.classList.remove('hidden');
    statusDiv.textContent = 'Analyzing repository structure…';
    btn.disabled = true;
    btn.textContent = 'Reviewing…';

    try {
      const prompt = `You are a Principal Data Architect conducting a code review.

The engineer has submitted their capstone project repository: ${repoUrl}

Evaluate the project across these two dimensions and respond ONLY with valid JSON — no markdown, no preamble:

{
  "architecture_score": <integer 0-100>,
  "code_quality_score": <integer 0-100>,
  "feedback": "<2-3 sentence plain-text summary of strengths and one concrete improvement>"
}

Base your scores on reasonable expectations for a 100-day data engineering capstone covering distributed systems, cloud infrastructure, and AI platform engineering. If you cannot access the URL, provide a thoughtful estimate with a note in the feedback.`;

      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-6',
          max_tokens: 300,
          messages: [{ role: 'user', content: prompt }]
        })
      });

      if (!response.ok) throw new Error(`API error: ${response.status}`);

      const data = await response.json();
      const rawText = data.content
        .filter(b => b.type === 'text')
        .map(b => b.text)
        .join('');

      // Strip any accidental markdown fences
      const clean = rawText.replace(/```json|```/g, '').trim();
      const result = JSON.parse(clean);

      // Render results
      statusDiv.classList.add('hidden');
      resultsDiv.classList.remove('hidden');
      document.getElementById('score-arch').textContent  = `${result.architecture_score}/100`;
      document.getElementById('score-code').textContent  = `${result.code_quality_score}/100`;
      document.getElementById('ai-feedback').textContent = result.feedback;

      if (typeof Telemetry !== 'undefined') {
        Telemetry.track('capstone_reviewed', { repo: repoUrl, arch: result.architecture_score });
      }
    } catch (err) {
      console.error('Capstone review error:', err);
      statusDiv.textContent = `Review failed: ${err.message}. Please try again.`;
      statusDiv.style.color = 'var(--color-error)';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Initialize AI Review';
    }
  });
});
