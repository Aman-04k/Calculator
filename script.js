(() => {
  'use strict';

  const STORAGE_KEYS = {
    theme: 'calculator_theme',
    history: 'calculator_history',
  };
  const MAX_DIGITS = 15;
  const MAX_HISTORY = 30;

  const state = {
    current: '0',
    previous: null,
    operator: null,
    lastOperator: null,
    lastOperand: null,
    waitingForOperand: false,
    justEvaluated: false,
    error: false,
    expression: '',
    history: [],
  };

  const els = {
    display: document.getElementById('display'),
    expression: document.getElementById('expression'),
    clearBtn: document.getElementById('clearBtn'),
    keypad: document.querySelector('.keypad'),
    opButtons: Array.from(document.querySelectorAll('.key-op')),
    themeToggle: document.getElementById('themeToggle'),
    historyToggle: document.getElementById('historyToggle'),
    historyPanel: document.getElementById('historyPanel'),
    historyList: document.getElementById('historyList'),
    historyEmpty: document.getElementById('historyEmpty'),
    clearHistoryBtn: document.getElementById('clearHistoryBtn'),
  };

  // --- Formatting & math helpers ---

  function normalizeNumber(value) {
    if (!Number.isFinite(value)) return null;
    if (Object.is(value, -0) || Math.abs(value) < 1e-15 && value === 0) return '0';
    // Strip IEEE-754 floating-point artifacts like 0.30000000000000004
    const cleaned = parseFloat(value.toPrecision(12));
    if (Object.is(cleaned, -0)) return '0';
    if (Math.abs(cleaned) >= 1e15 || (cleaned !== 0 && Math.abs(cleaned) < 1e-9)) {
      return cleaned.toExponential(8).replace(/\.?0+(e)/, '$1');
    }
    return String(cleaned);
  }

  function formatForDisplay(raw) {
    if (raw === 'Cannot divide by 0' || raw === 'Error') return raw;
    if (raw.includes('e') || raw.includes('E')) return raw;

    const isNegative = raw.startsWith('-');
    const unsigned = isNegative ? raw.slice(1) : raw;
    const [intPart, fracPart] = unsigned.split('.');

    const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const sign = isNegative ? '−' : '';

    return fracPart !== undefined ? `${sign}${formattedInt}.${fracPart}` : `${sign}${formattedInt}`;
  }

  function compute(a, operator, b) {
    switch (operator) {
      case '+':
        return a + b;
      case '−':
        return a - b;
      case '×':
        return a * b;
      case '÷':
        return b === 0 ? NaN : a / b;
      default:
        return b;
    }
  }

  function countDigits(str) {
    return str.replace(/[^0-9]/g, '').length;
  }

  // --- State actions ---

  function resetAll() {
    state.current = '0';
    state.previous = null;
    state.operator = null;
    state.lastOperator = null;
    state.lastOperand = null;
    state.waitingForOperand = false;
    state.justEvaluated = false;
    state.error = false;
    state.expression = '';
  }

  function handleClear() {
    const canClearEntry =
      !state.error &&
      state.current !== '0' &&
      !state.waitingForOperand &&
      !state.justEvaluated &&
      state.operator !== null;

    if (canClearEntry) {
      state.current = '0';
      render();
      return;
    }
    resetAll();
    render();
  }

  function handleDigit(digit) {
    if (state.error) {
      resetAll();
    }

    if (state.waitingForOperand || state.justEvaluated) {
      state.current = digit;
      state.waitingForOperand = false;
      if (state.justEvaluated) {
        state.expression = '';
        state.justEvaluated = false;
        state.lastOperator = null;
        state.lastOperand = null;
      }
      render();
      return;
    }

    if (state.current === '0') {
      state.current = digit;
    } else if (state.current === '-0') {
      state.current = `-${digit}`;
    } else if (countDigits(state.current) < MAX_DIGITS) {
      state.current += digit;
    }
    render();
  }

  function handleDecimal() {
    if (state.error) {
      resetAll();
    }

    if (state.waitingForOperand || state.justEvaluated) {
      state.current = '0.';
      state.waitingForOperand = false;
      if (state.justEvaluated) {
        state.expression = '';
        state.justEvaluated = false;
        state.lastOperator = null;
        state.lastOperand = null;
      }
      render();
      return;
    }

    if (!state.current.includes('.')) {
      state.current += '.';
    }
    render();
  }

  function handleBackspace() {
    if (state.error) {
      resetAll();
      render();
      return;
    }
    if (state.waitingForOperand) return;
    if (state.justEvaluated) {
      state.expression = '';
      state.justEvaluated = false;
      render();
      return;
    }

    const next = state.current.slice(0, -1);
    state.current = next === '' || next === '-' ? '0' : next;
    render();
  }

  function handleNegate() {
    if (state.error) return;
    if (state.current === '0' || state.current === '0.') return;
    state.current = state.current.startsWith('-')
      ? state.current.slice(1)
      : `-${state.current}`;
    state.justEvaluated = false;
    render();
  }

  function handlePercent() {
    if (state.error) return;
    const currentVal = parseFloat(state.current);
    if (!Number.isFinite(currentVal)) return;

    let result;
    if (state.previous !== null && (state.operator === '+' || state.operator === '−')) {
      result = (state.previous * currentVal) / 100;
    } else {
      result = currentVal / 100;
    }

    const normalized = normalizeNumber(result);
    if (normalized === null) {
      showError('Error');
      return;
    }
    state.current = normalized;
    state.waitingForOperand = false;
    state.justEvaluated = false;
    render();
  }

  function handleOperator(nextOp) {
    if (state.error) {
      resetAll();
    }

    const inputVal = parseFloat(state.current);

    // Pressing a different operator before entering the next operand swaps it cleanly.
    if (state.operator !== null && state.waitingForOperand) {
      state.operator = nextOp;
      state.expression = `${formatForDisplay(normalizeNumber(state.previous))} ${nextOp}`;
      render();
      return;
    }

    if (state.previous === null) {
      state.previous = inputVal;
    } else if (state.operator !== null) {
      const result = compute(state.previous, state.operator, inputVal);
      if (Number.isNaN(result)) {
        showError('Cannot divide by 0');
        return;
      }
      const normalized = normalizeNumber(result);
      if (normalized === null) {
        showError('Error');
        return;
      }
      state.previous = parseFloat(normalized);
      state.current = normalized;
    }

    state.operator = nextOp;
    state.waitingForOperand = true;
    state.justEvaluated = false;
    state.expression = `${formatForDisplay(normalizeNumber(state.previous))} ${nextOp}`;
    render();
  }

  function handleEquals() {
    if (state.error) {
      resetAll();
      render();
      return;
    }

    let left;
    let op;
    let right;

    if (state.operator !== null) {
      left = state.previous;
      op = state.operator;
      right = parseFloat(state.current);
      state.lastOperator = op;
      state.lastOperand = right;
      state.operator = null;
      state.previous = null;
    } else if (state.lastOperator !== null && state.lastOperand !== null) {
      left = parseFloat(state.current);
      op = state.lastOperator;
      right = state.lastOperand;
    } else {
      return;
    }

    const result = compute(left, op, right);
    if (Number.isNaN(result)) {
      showError('Cannot divide by 0');
      return;
    }

    const normalized = normalizeNumber(result);
    if (normalized === null) {
      showError('Error');
      return;
    }

    const exprText = `${formatForDisplay(normalizeNumber(left))} ${op} ${formatForDisplay(normalizeNumber(right))} =`;
    state.expression = exprText;
    state.current = normalized;
    state.waitingForOperand = false;
    state.justEvaluated = true;

    pushHistory(exprText.replace(/ =$/, ''), normalized);
    render();
  }

  function showError(message) {
    state.current = message;
    state.error = true;
    state.previous = null;
    state.operator = null;
    state.lastOperator = null;
    state.lastOperand = null;
    state.waitingForOperand = false;
    state.justEvaluated = false;
    render();
  }

  // --- History ---

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.history);
      const parsed = raw ? JSON.parse(raw) : [];
      state.history = Array.isArray(parsed) ? parsed.slice(0, MAX_HISTORY) : [];
    } catch {
      state.history = [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(state.history));
    } catch {
      // Ignore storage quota/access errors
    }
  }

  function pushHistory(expression, result) {
    state.history.unshift({ expression, result });
    if (state.history.length > MAX_HISTORY) {
      state.history.length = MAX_HISTORY;
    }
    saveHistory();
    renderHistory();
  }

  function renderHistory() {
    els.historyList.innerHTML = '';
    const hasItems = state.history.length > 0;
    els.historyEmpty.hidden = hasItems;
    els.clearHistoryBtn.disabled = !hasItems;

    for (const item of state.history) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'history-item';

      const exprEl = document.createElement('span');
      exprEl.className = 'history-expr';
      exprEl.textContent = `${item.expression} =`;

      const resEl = document.createElement('span');
      resEl.className = 'history-result';
      resEl.textContent = formatForDisplay(item.result);

      btn.append(exprEl, resEl);
      btn.addEventListener('click', () => {
        state.error = false;
        state.current = item.result;
        state.waitingForOperand = false;
        state.justEvaluated = true;
        state.expression = `${item.expression} =`;
        setHistoryOpen(false);
        render();
      });

      li.appendChild(btn);
      els.historyList.appendChild(li);
    }
  }

  function setHistoryOpen(open) {
    els.historyPanel.hidden = !open;
    els.historyToggle.setAttribute('aria-expanded', String(open));
  }

  // --- Theme ---

  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    els.themeToggle.setAttribute(
      'aria-label',
      resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
    );
    try {
      localStorage.setItem(STORAGE_KEYS.theme, resolved);
    } catch {
      // Ignore storage errors
    }
  }

  function loadTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(STORAGE_KEYS.theme);
    } catch {
      saved = null;
    }
    if (saved) {
      applyTheme(saved);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      applyTheme('light');
    } else {
      applyTheme('dark');
    }
  }

  // --- Rendering ---

  function render() {
    const displayText = formatForDisplay(state.current);
    els.display.textContent = displayText;
    els.expression.textContent = state.expression || '\u00A0';

    els.display.classList.remove('size-md', 'size-sm', 'size-xs', 'is-error');
    if (state.error) {
      els.display.classList.add('is-error');
    } else {
      const len = displayText.length;
      if (len > 15) els.display.classList.add('size-xs');
      else if (len > 11) els.display.classList.add('size-sm');
      else if (len > 8) els.display.classList.add('size-md');
    }

    const showC =
      !state.error &&
      state.current !== '0' &&
      !state.waitingForOperand &&
      !state.justEvaluated &&
      state.operator !== null;
    els.clearBtn.textContent = showC ? 'C' : 'AC';
    els.clearBtn.setAttribute('aria-label', showC ? 'Clear entry' : 'All clear');

    for (const btn of els.opButtons) {
      btn.classList.toggle(
        'is-active',
        state.waitingForOperand && btn.dataset.value === state.operator
      );
    }
  }

  function flashButton(selector) {
    const btn = document.querySelector(selector);
    if (!btn) return;
    btn.classList.add('is-pressed');
    window.setTimeout(() => btn.classList.remove('is-pressed'), 110);
  }

  // --- Event wiring ---

  els.keypad.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;

    const { action, value } = btn.dataset;
    switch (action) {
      case 'digit':
        handleDigit(value);
        break;
      case 'decimal':
        handleDecimal();
        break;
      case 'operator':
        handleOperator(value);
        break;
      case 'equals':
        handleEquals();
        break;
      case 'clear':
        handleClear();
        break;
      case 'backspace':
        handleBackspace();
        break;
      case 'percent':
        handlePercent();
        break;
      case 'negate':
        handleNegate();
        break;
      default:
        break;
    }
  });

  els.themeToggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  els.historyToggle.addEventListener('click', () => {
    const isOpen = !els.historyPanel.hidden;
    setHistoryOpen(!isOpen);
  });

  els.clearHistoryBtn.addEventListener('click', () => {
    state.history = [];
    saveHistory();
    renderHistory();
  });

  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const { key } = event;

    if (key === 'Escape' && !els.historyPanel.hidden) {
      setHistoryOpen(false);
      return;
    }

    if (/^[0-9]$/.test(key)) {
      event.preventDefault();
      handleDigit(key);
      flashButton(`[data-action="digit"][data-value="${key}"]`);
    } else if (key === '.') {
      event.preventDefault();
      handleDecimal();
      flashButton('[data-action="decimal"]');
    } else if (key === '+' || key === '-' || key === '*' || key === '/') {
      event.preventDefault();
      const opMap = { '+': '+', '-': '−', '*': '×', '/': '÷' };
      const op = opMap[key];
      handleOperator(op);
      flashButton(`[data-action="operator"][data-value="${op}"]`);
    } else if (key === 'Enter' || key === '=') {
      // Avoid intercepting Enter when focused on a topbar or history control
      if (
        key === 'Enter' &&
        event.target.closest('button') &&
        !event.target.closest('.keypad')
      ) {
        return;
      }
      event.preventDefault();
      handleEquals();
      flashButton('[data-action="equals"]');
    } else if (key === 'Backspace') {
      event.preventDefault();
      handleBackspace();
      flashButton('[data-action="backspace"]');
    } else if (key === 'Escape' || key === 'Delete' || key.toLowerCase() === 'c') {
      event.preventDefault();
      handleClear();
      flashButton('[data-action="clear"]');
    } else if (key === '%') {
      event.preventDefault();
      handlePercent();
      flashButton('[data-action="percent"]');
    }
  });

  // --- Init ---
  loadTheme();
  loadHistory();
  renderHistory();
  render();
})();
