/** Example too large to weigh on the welcome screen: downloaded when it is opened. */
import { createGolarion } from '../core/examples/golarion.js';

export async function loadGolarion() {
  const answer = await fetch(new URL('../../assets/examples/golarion.json', import.meta.url));
  if (!answer.ok) throw new Error(`golarion.json: ${answer.status}`);
  return createGolarion(await answer.json());
}