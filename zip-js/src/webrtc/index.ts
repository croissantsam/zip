// Entry point of the WebRTC module bundle. The Rust module embeds this bundle
// and runs it once per page and frame realm.

import { installIce } from './ice';
import { installPeerConnection } from './peer';

installIce();
installPeerConnection();
