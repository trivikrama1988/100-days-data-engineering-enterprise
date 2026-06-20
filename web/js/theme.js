// Theme Management System – Dynamic, Token-Based
const ThemeManager = {
  themes: ['light', 'dark', 'amoled', 'high-contrast'],
  defaultTheme: 'light',

  init() {
    this.loadTheme();
    this.createThemeSwitcher();
    this.setupSystemPreferenceListener();
    this.preventFouc();
  },

  loadTheme() {
    const savedTheme = localStorage.getItem('platform_theme');
    let theme = this.defaultTheme;
    if (savedTheme && this.themes.includes(savedTheme)) {
      theme = savedTheme;
    } else if (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      theme = 'dark';
    }
    this.applyTheme(theme);
  },

  applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('platform_theme', theme);
    this.updateActiveButton(theme);
    // Also set color-scheme for native UI elements
    document.documentElement.style.colorScheme = theme === 'dark' ? 'dark' : 'light';
    if (typeof Telemetry !== 'undefined') {
      Telemetry.track('theme_changed', { theme });
    }
  },

  createThemeSwitcher() {
    const container = document.getElementById('theme-switcher-container');
    if (!container) return;
    const switcher = document.createElement('div');
    switcher.className = 'theme-switcher';
    this.themes.forEach(theme => {
      const btn = document.createElement('button');
      btn.className = 'theme-btn';
      btn.textContent = theme === 'high-contrast' ? 'HC' : theme.charAt(0).toUpperCase() + theme.slice(1);
      btn.setAttribute('data-theme-name', theme);
      btn.addEventListener('click', () => this.applyTheme(theme));
      switcher.appendChild(btn);
    });
    container.appendChild(switcher);
    this.updateActiveButton(this.getCurrentTheme());
  },

  updateActiveButton(activeTheme) {
    const btns = document.querySelectorAll('.theme-btn');
    btns.forEach(btn => {
      if (btn.getAttribute('data-theme-name') === activeTheme) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
  },

  getCurrentTheme() {
    return document.documentElement.getAttribute('data-theme') || this.defaultTheme;
  },

  setupSystemPreferenceListener() {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
      if (!localStorage.getItem('platform_theme')) {
        this.applyTheme(e.matches ? 'dark' : 'light');
      }
    });
  },

  preventFouc() {
    // Ensure no flash of unstyled content
    document.documentElement.style.visibility = 'visible';
  }
};

// Initialize immediately to avoid FOUC
ThemeManager.init();