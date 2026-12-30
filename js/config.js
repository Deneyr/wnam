/** Réglages du site. Seul fichier à modifier pour un hébergement particulier. */
export const CONFIG = {
  /**
   * 'peer'  : rooms pair-à-pair entre navigateurs, site 100 % statique.
   * 'local' : rooms entre onglets d'un même navigateur, pour essayer sans réseau.
   * Un futur transport serveur s'ajoute dans js/net/transports.js.
   */
  transport: 'peer',
  /**
   * Options PeerJS. Vide = service public de mise en relation de PeerJS.
   * Pour ton propre serveur (à autoriser aussi dans la balise CSP d'index.html) : { host: 'exemple.fr', port: 443, path: '/', secure: true }
   */
  peer: {},
};
