/**
 * calendar.js — Özel Takvim Bileşeni
 * Vanilla JS ile yazılmış, tamamen bağımsız bir takvim widget'ı.
 */

class AppointmentCalendar {
  /**
   * @param {HTMLElement} container - Takvimin ekleneceği kapsayıcı
   * @param {Function} onSelect     - Tarih seçilince çağrılan callback(dateStr: 'YYYY-MM-DD')
   */
  constructor(container, onSelect) {
    this.container = container;
    this.onSelect  = onSelect;

    const now      = new Date();
    this.today     = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    this.viewYear  = now.getFullYear();
    this.viewMonth = now.getMonth();   // 0-indexed
    this.selected  = null;             // 'YYYY-MM-DD' | null

    this._render();
  }

  /* ── Public API ──────────────────────────────────── */

  setSelected(dateStr) {
    this.selected = dateStr;
    if (dateStr) {
      const d = new Date(dateStr);
      this.viewYear  = d.getFullYear();
      this.viewMonth = d.getMonth();
    }
    this._render();
  }

  /* ── Private ─────────────────────────────────────── */

  _isTodayOrLater(year, month, day) {
    const d = new Date(year, month, day);
    return d >= this.today;
  }

  _isSunday(year, month, day) {
    return new Date(year, month, day).getDay() === 0;
  }

  _toStr(year, month, day) {
    return `${year}-${String(month + 1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  }

  _render() {
    const TR_MONTHS = [
      'Ocak','Şubat','Mart','Nisan','Mayıs','Haziran',
      'Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'
    ];
    const TR_DAYS = ['Pt','Sa','Ça','Pe','Cu','Ct','Pz'];

    const y = this.viewYear;
    const m = this.viewMonth;

    // First day of month (0=Sun…6=Sat) → convert to Monday-start (0=Mon…6=Sun)
    const rawFirst = new Date(y, m, 1).getDay();
    const firstOffset = (rawFirst + 6) % 7;  // Mon=0, …, Sun=6

    const daysInMonth = new Date(y, m + 1, 0).getDate();

    // Can go back only to current month
    const canPrev = !(y === this.today.getFullYear() && m === this.today.getMonth());
    // Can go forward max 3 months
    const maxDate = new Date(this.today.getFullYear(), this.today.getMonth() + 3, 1);
    const canNext = new Date(y, m + 1, 1) < maxDate;

    this.container.innerHTML = `
      <div class="calendar-header">
        <button class="calendar-nav-btn" id="cal-prev"
          ${canPrev ? '' : 'disabled style="opacity:.25;pointer-events:none"'}>
          ‹
        </button>
        <span class="calendar-month-title">${TR_MONTHS[m]} ${y}</span>
        <button class="calendar-nav-btn" id="cal-next"
          ${canNext ? '' : 'disabled style="opacity:.25;pointer-events:none"'}>
          ›
        </button>
      </div>

      <div class="calendar-weekdays">
        ${TR_DAYS.map(d => `<div class="calendar-weekday">${d}</div>`).join('')}
      </div>

      <div class="calendar-grid" id="cal-grid"></div>
    `;

    /* Bind navigation */
    this.container.querySelector('#cal-prev')
      ?.addEventListener('click', () => this._changeMonth(-1));
    this.container.querySelector('#cal-next')
      ?.addEventListener('click', () => this._changeMonth(1));

    /* Build day cells */
    const grid = this.container.querySelector('#cal-grid');
    const cells = [];

    // Empty cells before month starts
    for (let i = 0; i < firstOffset; i++) {
      cells.push('<div class="cal-day empty"></div>');
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr  = this._toStr(y, m, day);
      const isToday  = dateStr === this._toStr(
        this.today.getFullYear(), this.today.getMonth(), this.today.getDate()
      );
      const isSelected = dateStr === this.selected;
      const disabled = !this._isTodayOrLater(y, m, day) || this._isSunday(y, m, day);

      let cls = 'cal-day';
      if (isToday)    cls += ' today';
      if (isSelected) cls += ' selected';
      if (disabled)   cls += ' disabled';

      cells.push(
        `<div class="${cls}" data-date="${dateStr}">${day}</div>`
      );
    }

    grid.innerHTML = cells.join('');

    /* Day click events */
    grid.querySelectorAll('.cal-day:not(.empty):not(.disabled)')
      .forEach(el => el.addEventListener('click', () => {
        const d = el.dataset.date;
        this.selected = d;
        this._render();
        this.onSelect(d);
      }));
  }

  _changeMonth(delta) {
    this.viewMonth += delta;
    if (this.viewMonth < 0)  { this.viewMonth = 11; this.viewYear--; }
    if (this.viewMonth > 11) { this.viewMonth = 0;  this.viewYear++; }
    this._render();
  }
}
