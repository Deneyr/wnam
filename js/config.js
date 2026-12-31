/** Site settings. The only file to edit for a particular hosting setup. */
export const CONFIG = {
  /**
   * 'peer'  : peer-to-peer rooms between browsers, 100% static site.
   * 'local' : rooms between tabs of one browser, to try things out without a network.
   * A future server transport goes in js/net/transports.js.
   */
  transport: 'peer',
  /**
   * PeerJS options. Empty = PeerJS's public signalling service.
   * For your own server (also allow it in the CSP tag of index.html): { host: 'example.org', port: 443, path: '/', secure: true }
   */
  peer: {},
};
