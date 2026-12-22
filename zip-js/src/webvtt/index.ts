// Entry point of the WebVTT bundle. The Rust module embeds this bundle and
// runs it once per page and frame realm.

import { installObjects } from './objects';
import { installTracks } from './track';

function install(): void {
  installObjects();
  installTracks();
}

install();
