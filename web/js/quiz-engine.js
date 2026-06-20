document.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('quiz-render-target');
    const dataEl = document.getElementById('quiz-data');

    if (!container || !dataEl || !dataEl.textContent.trim()) return;

    // Fisher-Yates shuffle
    function shuffleArray(array) {
        const arr = [...array];
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    try {
        const allQuestions = JSON.parse(dataEl.textContent);
        if (allQuestions.length === 0) {
            container.innerHTML = '<div style="padding: 20px; color: var(--text-muted);">No quiz data available for this module.</div>';
            return;
        }

        const MAX_QUESTIONS_PER_ATTEMPT = 5;
        const selectedQuestions = shuffleArray(allQuestions).slice(0, MAX_QUESTIONS_PER_ATTEMPT);

        let html = '<form id="assessment-form">';
        selectedQuestions.forEach((q, index) => {
            const qId = q.id || `fallback_${index}`;
            const shuffledOptions = shuffleArray(q.options);

            html += `
            <div class="q-card" data-id="${qId}">
                <div class="q-title">${index + 1}. ${q.question}</div>
                <div class="q-options">
                    ${shuffledOptions.map((opt, optIndex) => {
                        const uniqueId = `q_${qId}_opt_${optIndex}`;
                        const safeOpt = typeof opt === 'string' ? opt.replace(/"/g, '&quot;') : opt;
                        return `
                        <label class="opt-label-wrapper">
                            <input type="radio" name="q_${qId}" value="${safeOpt}" id="${uniqueId}" class="opt-input">
                            <span class="opt-text">${opt}</span>
                        </label>`;
                    }).join('')}
                </div>
            </div>`;
        });
        html += '<button type="submit" class="submit-btn" id="submit-btn">Validate Answers</button></form>';
        container.innerHTML = html;

        // Create or get notification div
        let notificationDiv = document.getElementById('quiz-notification');
        if (!notificationDiv) {
            notificationDiv = document.createElement('div');
            notificationDiv.id = 'quiz-notification';
            notificationDiv.style.marginTop = '1rem';
            notificationDiv.style.fontWeight = '500';
            container.parentNode.insertBefore(notificationDiv, container.nextSibling);
        }

        // Handle submission
        document.getElementById('assessment-form').addEventListener('submit', (e) => {
            e.preventDefault();
            let score = 0;
            let answeredCount = 0;

            selectedQuestions.forEach((q, index) => {
                const qId = q.id || `fallback_${index}`;
                const card = document.querySelector(`.q-card[data-id="${qId}"]`);
                const inputs = card.querySelectorAll('.opt-input');
                const selected = card.querySelector(`input[name="q_${qId}"]:checked`);

                inputs.forEach(input => input.disabled = true);

                const safeCorrect = typeof q.correct === 'string' ? q.correct.replace(/"/g, '&quot;') : q.correct;
                const correctInput = Array.from(inputs).find(input => input.value === safeCorrect);

                // Highlight correct answer (green)
                if (correctInput) {
                    const correctLabel = correctInput.closest('.opt-label-wrapper');
                    if (correctLabel) correctLabel.classList.add('is-correct');
                }

                // Handle user's selection
                if (selected) {
                    answeredCount++;
                    if (selected.value === safeCorrect) {
                        score++;
                    } else {
                        // Highlight wrong selected answer (red)
                        const wrongLabel = selected.closest('.opt-label-wrapper');
                        if (wrongLabel) wrongLabel.classList.add('is-wrong');
                    }
                }

                // Add explanation box
                card.insertAdjacentHTML('beforeend', `
                    <div class="explanation-box">
                        <strong>Architecture Note:</strong> ${q.explanation}
                    </div>
                `);
            });

            const btn = document.getElementById('submit-btn');
            btn.textContent = `Validation Complete (Score: ${score}/${selectedQuestions.length})`;
            btn.disabled = true;
            btn.style.opacity = "0.7";
            btn.style.cursor = "not-allowed";

            if (answeredCount < selectedQuestions.length) {
                notificationDiv.textContent = `⚠️ You missed ${selectedQuestions.length - answeredCount} question(s). They are marked incorrect.`;
                notificationDiv.style.color = 'var(--warning)';
            } else {
                notificationDiv.textContent = `✅ Quiz complete. Score: ${score}/${selectedQuestions.length}`;
                notificationDiv.style.color = 'var(--success)';
            }

            if (typeof Telemetry !== 'undefined') {
                Telemetry.track('quiz_submitted', {
                    score: score,
                    total: selectedQuestions.length,
                    passed: (score/selectedQuestions.length) >= 0.7
                });
            }
        });
    } catch (error) {
        console.error("Quiz JSON Parsing Error:", error);
        container.innerHTML = `<div style="color: #991B1B; padding: 20px; background: #FEF2F2; border-radius: 8px;"><strong>Error loading quiz data.</strong> Check console for details.</div>`;
    }
});