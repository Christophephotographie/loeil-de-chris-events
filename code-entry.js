(() => {
  for (const input of document.querySelectorAll('[data-code-entry]')) {
    const length = input.maxLength;
    const normalize = input.dataset.codeEntry === 'digits'
      ? value => value.replace(/[^0-9]/g, '')
      : value => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const entry = document.createElement('div');
    entry.className = 'code-entry code-entry-' + length;
    const slots = document.createElement('div');
    slots.className = 'code-entry-slots';
    slots.setAttribute('aria-hidden', 'true');

    const cells = Array.from({length}, () => {
      const cell = document.createElement('span');
      slots.append(cell);
      return cell;
    });
    input.before(entry);
    entry.append(input, slots);

    function refresh() {
      const value = input.value;
      const focused = document.activeElement === input;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      cells.forEach((cell, index) => {
        cell.textContent = value[index] ? (input.type === 'password' ? '•' : value[index]) : '';
        cell.classList.toggle('code-entry-current', focused && (
          start === end ? index === Math.min(start, length - 1) : index >= start && index < end
        ));
      });
    }

    let completed = '';
    function onInput(event) {
      if (event.isComposing) return;
      const value = normalize(input.value).slice(0, length);
      if (input.value !== value) {
        const start = normalize(input.value.slice(0, input.selectionStart)).length;
        const end = normalize(input.value.slice(0, input.selectionEnd)).length;
        input.value = value;
        input.setSelectionRange(start, end);
      }
      refresh();
      if (value.length !== length) completed = '';
      else if (value !== completed) {
        completed = value;
        input.dispatchEvent(new CustomEvent('code:complete'));
      }
    }

    input.addEventListener('code:reset', () => { completed = ''; });
    input.addEventListener('input', onInput);
    input.addEventListener('compositionend', onInput);
    input.addEventListener('change', onInput);
    for (const event of ['focus', 'blur', 'select', 'keyup', 'click']) {
      input.addEventListener(event, refresh);
    }
    input.addEventListener('paste', event => {
      const raw = event.clipboardData?.getData('text');
      if (raw === undefined) return;
      const text = normalize(raw);
      // Let normal pastes use the native editing and undo stack.
      if (text === raw) return;
      event.preventDefault();
      const {selectionStart: start, selectionEnd: end} = input;
      const available = length - (input.value.length - (end - start));
      input.setRangeText(text.slice(0, available), start, end, 'end');
      input.dispatchEvent(new Event('input', {bubbles: true}));
    });
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === input) refresh();
    });
    window.addEventListener('pageshow', refresh);
    refresh();
  }
})();
