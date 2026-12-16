// The site's front door on Cloudflare. Astro answers every request as before;
// this file exists only so the Stories background worker (the Storyteller)
// can live alongside it.

import { handle } from '@astrojs/cloudflare/handler';

export { Storyteller } from './lib/stories/storyteller.js';

export default { fetch: handle };
