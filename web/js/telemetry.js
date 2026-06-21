const Telemetry = {
  MAX_STORED_EVENTS: 500,
  performanceEntries: [],

  init() {
    this.userId = localStorage.getItem('platform_user_id');
    this.isGuest = false;

    if (!this.userId) {
      this.userId = 'guest_' + Math.random().toString(36).substring(2, 10);
      this.isGuest = true;
      localStorage.setItem('platform_user_id', this.userId);
    }

    this.sessionStart = Date.now();
    this.track('page_view', {
      path: window.location.pathname,
      title: document.title,
      referrer: document.referrer,
      viewport: `${window.innerWidth}x${window.innerHeight}`
    });

    this.setupGlobalListeners();
    this.setupTimeTracker();
    this.setupVisibilityTracker();
    this.setupPerformanceMonitoring();
    this.updateUserUI();
  },

  track(eventName, data = {}) {
    const payload = {
      event: eventName,
      user_id: this.userId,
      timestamp: new Date().toISOString(),
      data: data
    };

    console.log(`📡 [Telemetry: ${eventName}]`, payload);

    let history = JSON.parse(localStorage.getItem('telemetry_events') || '[]');
    history.push(payload);

    if (history.length > this.MAX_STORED_EVENTS) {
      history = history.slice(-this.MAX_STORED_EVENTS);
    }

    localStorage.setItem('telemetry_events', JSON.stringify(history));
  },

  setupGlobalListeners() {
    // Debounced click tracking for better performance
    let clickTimeout;
    document.addEventListener('click', (e) => {
      if (clickTimeout) clearTimeout(clickTimeout);
      clickTimeout = setTimeout(() => {
        const target = e.target.closest('a, button, .opt-label, .day-card');
        if (target) {
          this.track('interaction_click', {
            element_type: target.tagName,
            text: target.innerText.trim().substring(0, 50),
            href: target.href || null,
            className: target.className
          });
        }
      }, 50);
    });
  },

  setupTimeTracker() {
    window.addEventListener('beforeunload', () => {
      const timeSpentSeconds = Math.round((Date.now() - this.sessionStart) / 1000);
      this.track('page_exit', { time_spent_seconds: timeSpentSeconds });
    });
  },

  setupVisibilityTracker() {
    let hiddenStart = null;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        hiddenStart = Date.now();
      } else if (hiddenStart) {
        const hiddenSeconds = Math.round((Date.now() - hiddenStart) / 1000);
        this.track('tab_hidden', { duration_seconds: hiddenSeconds });
        hiddenStart = null;
      }
    });
  },

  setupPerformanceMonitoring() {
    if ('performance' in window && 'getEntriesByType' in performance) {
      setTimeout(() => {
        const navTiming = performance.getEntriesByType('navigation')[0];
        if (navTiming) {
          this.track('performance_metrics', {
            domContentLoaded: navTiming.domContentLoadedEventEnd - navTiming.fetchStart,
            loadComplete: navTiming.loadEventEnd - navTiming.fetchStart,
            firstPaint: performance.getEntriesByType('paint')[0]?.startTime || null
          });
        }
      }, 0);
    }
  },

  updateUserUI() {
    const userBadge = document.getElementById('user-profile-badge');
    if (userBadge) {
      userBadge.innerHTML = this.isGuest
        ? `<span>👤 Guest (${this.userId.substring(0,8)})</span>`
        : `<span>🟢 Logged In</span>`;
    }
  }
};

// Initialize only in browser environment, after DOM is ready so updateUserUI finds its element
if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => Telemetry.init());
  } else {
    Telemetry.init();
  }
}