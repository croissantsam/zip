// Entry point of the WebRTC ICE bundle. The Rust module embeds this bundle and
// runs it once per page and frame realm.

import { installIce } from './ice';

installIce();
