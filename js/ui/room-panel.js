import { CONFIG } from '../config.js';
import { openDialog, toast } from './dialogs.js';
import { button, fill, h, icon } from './dom.js';
import { tr } from '../core/i18n.js';

export function openRoomPanel(app) {
  return openDialog({ title: tr('Room : {name}', { name: app.campaign.name }) }, (close) => {
    const body = h('div', { class: 'room' });
    const render = () => {
      if (!body.isConnected && body.dataset.ready) return;
      const { room } = app;
      if (!room) {
        fill(body, 
          h('p', {}, tr('Ouvre une room pour que tes joueurs rejoignent la carte. Ils ne reçoivent que ce que leur groupe connaît ; leurs annotations s’ajoutent au fichier de campagne.')),
          h('p', { class: 'hint' }, tr('La partie passe par ton navigateur : garde cet onglet ouvert pendant toute la session.')),
          h('footer', {}, button(tr('Ouvrir la room'), () => app.openRoom(), { iconName: 'radio', kind: 'primary' })));
        return;
      }
      if (room.status !== 'open') { fill(body, h('p', { class: 'state' }, tr('Ouverture de la room…'))); return; }
      const link = `${location.origin}${location.pathname}#room=${room.code}`;
      fill(body, 
        h('div', { class: 'code', 'aria-label': `Code ${room.code}` }, [...room.code].map((c) => h('span', {}, c))),
        h('div', { class: 'share' }, h('input', { readOnly: true, value: link, 'aria-label': tr('Lien d’invitation'), onclick: (e) => e.target.select() }),
          button(tr('Copier le lien'), async () => {
            try { await navigator.clipboard.writeText(link); toast(tr('Lien copié.')); } catch { body.querySelector('input').select(); toast(tr('Copie bloquée par le navigateur : utilise Ctrl+C.')); }
          }, { iconName: 'copy', kind: 'primary' })),
        CONFIG.transport === 'local' && h('p', { class: 'hint' }, tr('Mode essai : seuls les onglets de ce navigateur peuvent rejoindre.')),
        h('h3', {}, room.peers.length ? tr('Joueurs ({n})', { n: room.peers.length }) : tr('En attente des joueurs')),
        room.peers.length ? h('ul', { class: 'peer-list' }, room.peers.map((p) => h('li', { style: { '--c': p.color } }, icon('user', 18), p.name)))
          : h('p', { class: 'hint' }, tr('Envoie le lien, ou dicte le code.')),
        h('footer', {}, button(tr('Fermer la room'), () => { app.closeRoom(); close(); }, { kind: 'danger-text quiet' }), button(tr('Retour à la carte'), () => close(), { kind: 'primary' })));
    };
    app.onChange((reason) => { if (reason === 'context') { body.dataset.ready = '1'; render(); } });
    render();
    return body;
  });
}
