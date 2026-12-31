import { h, button, iconButton } from './dom.js';
import { tr } from '../core/i18n.js';

/** Opens a dialog. build(close) returns its content; corner: a button for its top right corner. Resolves with the value passed to close(). */
export function openDialog({ title, cls = '', closable = true, corner }, build) {
  return new Promise((resolve) => {
    let result = null;
    const close = (value = null) => { result = value; dialog.close(); };
    const dialog = h('dialog', { class: `dialog ${cls}`, 'aria-label': title },
      h('header', {}, h('h2', {}, title), corner, closable && iconButton('x', tr('Fermer'), () => close())),
      build(close));
    dialog.addEventListener('cancel', (e) => { if (!closable) e.preventDefault(); });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    dialog.addEventListener('pointerdown', (e) => { if (closable && e.target === dialog) close(); });
    document.body.append(dialog);
    dialog.showModal();
    // Otherwise the corner button, first in the page, would take the focus: Enter must not trigger it.
    if (corner) dialog.querySelector(':scope > :not(header) :is(input, button)')?.focus();
  });
}

export const askText = ({ title, label, value = '', action = tr('Valider'), hint, maxLength = 80, corner }) =>
  openDialog({ title, cls: 'small', corner }, (close) => {
    const input = h('input', { value, maxLength, required: true, autocomplete: 'off', id: 'ask-text' });
    queueMicrotask(() => input.select());
    return h('form', { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) close(input.value.trim()); } },
      h('div', { class: 'field' }, h('label', { htmlFor: 'ask-text' }, label), input, hint && h('p', { class: 'hint' }, hint)),
      h('footer', {}, button(tr('Annuler'), () => close()), h('button', { class: 'btn primary', type: 'submit' }, action)));
  });

export const askConfirm = ({ title, text, action, danger = false }) =>
  openDialog({ title, cls: 'small' }, (close) => h('div', {}, h('p', {}, text),
    h('footer', {}, button(tr('Annuler'), () => close(false)), button(action, () => close(true), { kind: danger ? 'danger' : 'primary' }))));

let holder = null;
export function toast(message, kind = '') {
  holder ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status' }));
  const el = h('div', { class: `toast ${kind}` }, message);
  holder.append(el);
  // Moves back to the front: otherwise an open dialog would hide the message.
  if (holder.showPopover) { holder.popover = 'manual'; if (holder.matches(':popover-open')) holder.hidePopover(); holder.showPopover(); }
  setTimeout(() => el.classList.add('leaving'), 4200);
  setTimeout(() => el.remove(), 4600);
}
