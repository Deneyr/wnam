import { h, button, iconButton } from './dom.js';

/** Ouvre une boîte de dialogue. build(close) renvoie son contenu. Résout avec la valeur passée à close(). */
export function openDialog({ title, cls = '', closable = true }, build) {
  return new Promise((resolve) => {
    let result = null;
    const close = (value = null) => { result = value; dialog.close(); };
    const dialog = h('dialog', { class: `dialog ${cls}`, 'aria-label': title },
      h('header', {}, h('h2', {}, title), closable && iconButton('x', 'Fermer', () => close())),
      build(close));
    dialog.addEventListener('cancel', (e) => { if (!closable) e.preventDefault(); });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    dialog.addEventListener('pointerdown', (e) => { if (closable && e.target === dialog) close(); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export const askText = ({ title, label, value = '', action = 'Valider', hint, maxLength = 80 }) =>
  openDialog({ title, cls: 'small' }, (close) => {
    const input = h('input', { value, maxLength, required: true, autocomplete: 'off', id: 'ask-text' });
    queueMicrotask(() => input.select());
    return h('form', { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) close(input.value.trim()); } },
      h('div', { class: 'field' }, h('label', { htmlFor: 'ask-text' }, label), input, hint && h('p', { class: 'hint' }, hint)),
      h('footer', {}, button('Annuler', () => close()), h('button', { class: 'btn primary', type: 'submit' }, action)));
  });

export const askConfirm = ({ title, text, action, danger = false }) =>
  openDialog({ title, cls: 'small' }, (close) => h('div', {}, h('p', {}, text),
    h('footer', {}, button('Annuler', () => close(false)), button(action, () => close(true), { kind: danger ? 'danger' : 'primary' }))));

let holder = null;
export function toast(message, kind = '') {
  holder ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status' }));
  const el = h('div', { class: `toast ${kind}` }, message);
  holder.append(el);
  // Repasse au premier plan : sinon une boîte de dialogue ouverte cacherait le message.
  if (holder.showPopover) { holder.popover = 'manual'; if (holder.matches(':popover-open')) holder.hidePopover(); holder.showPopover(); }
  setTimeout(() => el.classList.add('leaving'), 4200);
  setTimeout(() => el.remove(), 4600);
}
