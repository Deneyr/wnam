/** Welcome screen: worlds, parties, import, export and access to a room. */
import { EXAMPLES } from '../core/examples/index.js';
import { normalizeRoomCode } from '../core/ids.js';
import { FileError, isWorld } from '../core/schema.js';
import { createWorld } from '../core/world.js';
import { worldThumbnail } from '../render/thumbnail.js';
import { loadGolarion } from '../storage/examples.js';
import { downloadDocument, pickDocuments } from '../storage/files.js';
import { askConfirm, askText, openDialog, toast } from './dialogs.js';
import { folderPanel } from './folder-panel.js';
import { button, field, h, icon, iconButton } from './dom.js';
import { languageButton } from './language.js';
import { paizoNotice } from './paizo-notice.js';
import { plural, tr } from '../core/i18n.js';

export async function openLibraryPanel({ library, app, openWorld, first = false }) {
  await app?.flush();
  return openDialog({ title: first ? 'WNAM' : tr('Mes mondes'), cls: `library ${first ? 'welcome' : ''}`, closable: !first, corner: first && languageButton() }, (close) => {
    const list = h('div', { class: 'worlds' });
    const enter = async (world) => { close(); await openWorld(world); };

    const refresh = async () => {
      const docs = await library.all();
      const worlds = docs.filter(isWorld).sort((a, b) => a.name.localeCompare(b.name));
      list.replaceChildren(...worlds.map((world) => worldRow(world, docs.filter((d) => d.worldId === world.id))));
      list.hidden = !worlds.length;
    };

    const worldRow = (world, groups) => h('section', { class: 'world', 'data-open': world.id === app?.world?.id ? '' : null },
      h('header', {},
        h('button', { type: 'button', class: 'open', onclick: () => enter(world) }, icon('globe', 20), h('strong', {}, world.name),
          h('small', {}, `${plural(Object.keys(world.biomes).length, '{n} biome', '{n} biomes')}, ${plural(Object.keys(world.pois).length, '{n} lieu', '{n} lieux')}`)),
        world.id === app?.world?.id && iconButton('pencil', tr('Renommer le monde'), async () => {
          const name = await askText({ title: tr('Renommer'), label: tr('Nom du monde'), value: world.name });
          if (name) { app.rename(name); await app.flush(); refresh(); }
        }),
        iconButton('download', tr('Exporter le monde {name}', { name: world.name }), () => downloadDocument(world)),
        iconButton('trash-2', tr('Supprimer {name}', { name: world.name }), async () => {
          const ok = await askConfirm({ title: tr('Supprimer ce monde ?'), danger: true, action: tr('Supprimer'),
            text: `${tr('« {name} » sera effacé, avec tous ses groupes.', { name: world.name })} ${gone()}` });
          if (!ok) return;
          await app?.discard([world, ...groups].map((d) => d.id));
          await Promise.all([world, ...groups].map((d) => library.remove(d.id)));
          if (world.id === app?.world?.id) location.reload(); else refresh();
        })),
      groups.length > 0 && h('ul', {}, groups.map((g) => h('li', {}, icon('users', 16), h('span', {}, g.name),
        iconButton('download', tr('Exporter la campagne {name}', { name: g.name }), () => downloadDocument(g)),
        iconButton('trash-2', tr('Supprimer {name}', { name: g.name }), async () => {
          if (!await askConfirm({ title: tr('Supprimer ce groupe ?'), danger: true, action: tr('Supprimer'), text: `${tr('Le brouillard et les annotations de « {name} » seront effacés. Le monde n’est pas touché.', { name: g.name })} ${gone()}` })) return;
          await app?.discard([g.id]);
          await library.remove(g.id);
          if (world.id === app?.world?.id) { await app.open(app.world); }
          refresh();
        })))));

    /** What happens to the files of a deleted document. */
    const gone = () => (library.folder.state === 'none' ? tr('Cette action est définitive.') : tr('Une copie restera dans les archives de ton dossier.'));

    /** Documents have just been taken from the folder: the list and the open world must follow. */
    const afterSync = async (ids) => {
      await refresh();
      const docs = await library.all();
      const open = app?.world && docs.find((d) => d.id === app.world.id);
      if (open && docs.some((d) => ids.includes(d.id) && (d.id === open.id || d.worldId === open.id))) await app.open(open);
    };

    const create = async () => {
      const name = await askText({ title: tr('Nouveau monde'), label: tr('Nom du monde'), action: tr('Créer') });
      if (!name) return;
      const world = createWorld(name);
      await library.put(world);
      enter(world);
    };
    const openExample = async ({ world, campaigns }) => {
      await Promise.all([world, ...campaigns].map((d) => library.put(d)));
      enter(world);
    };
    const load = async () => {
      try {
        const docs = await pickDocuments();
        if (!docs.length) return;
        const existing = await library.all();
        const clash = docs.filter((d) => existing.some((e) => e.id === d.id));
        if (clash.length && !await askConfirm({ title: tr('Remplacer ?'), action: tr('Remplacer'), danger: true, text: tr('Déjà présent ici : {names}. La version importée remplacera la tienne.', { names: clash.map((d) => d.name).join(', ') }) })) return;
        await Promise.all(docs.map((d) => library.put(d)));
        const orphan = docs.find((d) => !isWorld(d) && ![...existing, ...docs].some((w) => w.id === d.worldId));
        if (orphan) toast(tr('« {name} » est importée. Importe aussi son monde ({world}) pour l’ouvrir.', { name: orphan.name, world: orphan.worldName }));
        else toast(docs.length > 1 ? tr('{n} fichiers importés.', { n: docs.length }) : tr('« {name} » est importé.', { name: docs[0].name }));
        const openId = app?.world?.id;
        const openNow = openId && docs.some((d) => d.id === openId || d.worldId === openId);
        if (openNow) await app.open(await library.get(app.world.id));
        refresh();
      } catch (e) { toast(e instanceof FileError ? e.message : tr('Import impossible.'), 'error'); }
    };

    const code = h('input', { placeholder: 'ABC234', maxLength: 7, autocomplete: 'off', class: 'code-input', oninput: (e) => { e.target.value = normalizeRoomCode(e.target.value); } });
    const join = h('form', { class: 'join', onsubmit: (e) => { e.preventDefault(); if (code.value.length === 6) { location.hash = `room=${code.value}`; } else toast(tr('Le code compte 6 caractères.')); } },
      field(tr('Rejoindre une room'), code), h('button', { class: 'btn', type: 'submit' }, icon('door-open', 18), tr('Rejoindre')));

    const openGolarion = async (e) => {
      const card = e.currentTarget;
      card.disabled = true;
      try { await openExample(await loadGolarion()); } catch { toast(tr('Exemple indisponible : vérifie ta connexion.'), 'error'); card.disabled = false; }
    };

    /** Two thumbnails drawn from the real worlds, and a picture for the third, only downloaded when opened. */
    const examples = h('section', { class: 'examples' }, h('h3', {}, tr('Explorer un exemple')), h('div', {}, EXAMPLES.map((example) => {
      const made = example.create();
      return h('button', { type: 'button', onclick: () => openExample(made) },
        worldThumbnail(made.world, 210, 124), h('strong', {}, example.name), h('small', {}, example.text));
    }),
      h('button', { type: 'button', class: 'wide', onclick: openGolarion }, h('img', { src: 'assets/examples/golarion.png', alt: '', width: 210, height: 124 }),
        h('strong', {}, 'Golarion'), h('small', {}, tr('L’univers de Pathfinder : 80 000 cases de terre et 40 pays. Carte de fan, non officielle.')))),
      paizoNotice());

    refresh();
    return h('div', {},
      first && h('p', { class: 'tagline' }, 'Who needs a map?'),
      first && h('p', { class: 'lead' }, tr('Dessine ton monde en hexagones, puis lève la brume case par case pour chaque groupe de joueurs.')),
      list,
      h('div', { class: 'actions' },
        button(tr('Nouveau monde'), create, { iconName: 'plus', kind: 'primary' }),
        button(tr('Importer'), load, { iconName: 'upload' })),
      examples,
      folderPanel(library, { afterSync, first }),
      join,
      !library.persistent && h('p', { class: 'hint' }, tr('Ce navigateur bloque le stockage local : pense à exporter ton travail.')));
  });
}
