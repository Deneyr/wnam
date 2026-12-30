/** Accueil : mondes, groupes, import, export et accès à une room. */
import { EXAMPLES } from '../core/examples/index.js';
import { normalizeRoomCode } from '../core/ids.js';
import { FileError, isWorld } from '../core/schema.js';
import { createWorld } from '../core/world.js';
import { worldThumbnail } from '../render/thumbnail.js';
import { downloadDocument, pickDocuments } from '../storage/files.js';
import { askConfirm, askText, openDialog, toast } from './dialogs.js';
import { folderPanel } from './folder-panel.js';
import { button, field, h, icon, iconButton } from './dom.js';

export async function openLibraryPanel({ library, app, openWorld, first = false }) {
  await app?.flush();
  return openDialog({ title: first ? 'WNAM' : 'Mes mondes', cls: `library ${first ? 'welcome' : ''}`, closable: !first }, (close) => {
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
          h('small', {}, `${Object.keys(world.biomes).length} biomes, ${Object.keys(world.pois).length} lieux`)),
        world.id === app?.world?.id && iconButton('pencil', 'Renommer le monde', async () => {
          const name = await askText({ title: 'Renommer', label: 'Nom du monde', value: world.name });
          if (name) { app.rename(name); await app.flush(); refresh(); }
        }),
        iconButton('download', `Exporter le monde ${world.name}`, () => downloadDocument(world)),
        iconButton('trash-2', `Supprimer ${world.name}`, async () => {
          const ok = await askConfirm({ title: 'Supprimer ce monde ?', danger: true, action: 'Supprimer',
            text: `« ${world.name} » et ses ${groups.length} groupe(s) seront effacés. ${gone()}` });
          if (!ok) return;
          await app?.discard([world, ...groups].map((d) => d.id));
          await Promise.all([world, ...groups].map((d) => library.remove(d.id)));
          if (world.id === app?.world?.id) location.reload(); else refresh();
        })),
      groups.length > 0 && h('ul', {}, groups.map((g) => h('li', {}, icon('users', 16), h('span', {}, g.name),
        iconButton('download', `Exporter la campagne ${g.name}`, () => downloadDocument(g)),
        iconButton('trash-2', `Supprimer ${g.name}`, async () => {
          if (!await askConfirm({ title: 'Supprimer ce groupe ?', danger: true, action: 'Supprimer', text: `Le brouillard et les annotations de « ${g.name} » seront effacés. Le monde n’est pas touché. ${gone()}` })) return;
          await app?.discard([g.id]);
          await library.remove(g.id);
          if (world.id === app?.world?.id) { await app.open(app.world); }
          refresh();
        })))));

    /** Ce qui arrive aux fichiers d'un document supprimé. */
    const gone = () => (library.folder.state === 'none' ? 'Cette action est définitive.' : 'Une copie restera dans les archives de ton dossier.');

    /** Des documents viennent d'être repris du dossier : la liste et le monde ouvert doivent suivre. */
    const afterSync = async (ids) => {
      await refresh();
      const docs = await library.all();
      const open = app?.world && docs.find((d) => d.id === app.world.id);
      if (open && docs.some((d) => ids.includes(d.id) && (d.id === open.id || d.worldId === open.id))) await app.open(open);
    };

    const create = async () => {
      const name = await askText({ title: 'Nouveau monde', label: 'Nom du monde', action: 'Créer' });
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
        if (clash.length && !await askConfirm({ title: 'Remplacer ?', action: 'Remplacer', danger: true, text: `Déjà présent ici : ${clash.map((d) => d.name).join(', ')}. La version importée remplacera la tienne.` })) return;
        await Promise.all(docs.map((d) => library.put(d)));
        const orphan = docs.find((d) => !isWorld(d) && ![...existing, ...docs].some((w) => w.id === d.worldId));
        if (orphan) toast(`« ${orphan.name} » est importée. Importe aussi son monde (${orphan.worldName}) pour l’ouvrir.`);
        else toast(docs.length > 1 ? `${docs.length} fichiers importés.` : `« ${docs[0].name} » est importé.`);
        const openId = app?.world?.id;
        const openNow = openId && docs.some((d) => d.id === openId || d.worldId === openId);
        if (openNow) await app.open(await library.get(app.world.id));
        refresh();
      } catch (e) { toast(e instanceof FileError ? e.message : 'Import impossible.', 'error'); }
    };

    const code = h('input', { placeholder: 'ABC234', maxLength: 7, autocomplete: 'off', class: 'code-input', oninput: (e) => { e.target.value = normalizeRoomCode(e.target.value); } });
    const join = h('form', { class: 'join', onsubmit: (e) => { e.preventDefault(); if (code.value.length === 6) { location.hash = `room=${code.value}`; } else toast('Le code compte 6 caractères.'); } },
      field('Rejoindre une room', code), h('button', { class: 'btn', type: 'submit' }, icon('door-open', 18), 'Rejoindre'));

    /** Deux vignettes cliquables, dessinées à partir des vrais mondes. */
    const examples = h('section', { class: 'examples' }, h('h3', {}, 'Explorer un exemple'), h('div', {}, EXAMPLES.map((example) => {
      const made = example.create();
      return h('button', { type: 'button', onclick: () => openExample(made) },
        worldThumbnail(made.world, 210, 124), h('strong', {}, example.name), h('small', {}, example.text));
    })));

    refresh();
    return h('div', {},
      first && h('p', { class: 'tagline' }, 'Who needs a map?'),
      first && h('p', { class: 'lead' }, 'Dessine ton monde en hexagones, puis lève la brume case par case pour chaque groupe de joueurs.'),
      list,
      h('div', { class: 'actions' },
        button('Nouveau monde', create, { iconName: 'plus', kind: 'primary' }),
        button('Importer', load, { iconName: 'upload' })),
      examples,
      folderPanel(library, { afterSync, first }),
      join,
      !library.persistent && h('p', { class: 'hint' }, 'Ce navigateur bloque le stockage local : pense à exporter ton travail.'));
  });
}
