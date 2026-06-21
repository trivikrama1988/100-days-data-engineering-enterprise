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

  // ── Capstone AI Review ───────────────────────────────────────────────────
  // Requires a backend proxy to inject the API key — direct browser calls to
  // the Anthropic API are blocked by CORS and would expose credentials.
  const form = document.getElementById('capstone-form');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const repoUrl = document.getElementById('repo-url').value.trim();
    if (!repoUrl) return alert('Enter a repository URL');

    const consoleDiv = document.getElementById('ai-output-console');
    const statusDiv  = document.getElementById('ai-status');

    consoleDiv.classList.remove('hidden');
    statusDiv.classList.remove('hidden');
    statusDiv.textContent = 'AI review requires a backend service. Connect a server-side proxy to enable this feature.';

    if (typeof Telemetry !== 'undefined') {
      Telemetry.track('capstone_submitted', { repo: repoUrl });
    }
  });
});
