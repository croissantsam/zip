# WebRTC ICE — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

## Surface

`src/webrtc/` holds the `RTCIceTransport` extension from `webrtc-ice.idl`, the
`RTCIceCandidate` constructor from `webrtc.idl`, and the minimal
`RTCPeerConnection` that the `webrtc-priority/` cases drive:

- `ice.ts` — the `RTCIceTransport` class, `gather()`, `start()`,
  `addRemoteCandidate()`, `stop()`, the `EventTarget` handlers and the
  microtask event queue.
- `candidate.ts` — `RTCIceCandidate` and its parsed attributes.
- `support.ts` — candidate parsing and encoding, ICE-character validation,
  the `RTCPriorityType` conversion, unsigned-number and double conversion,
  handler attributes and `DOMException` helpers.
- `peer.ts` — `RTCPeerConnection`: loopback offer/answer signaling, data-channel
  in-band negotiation and the remote `datachannel` event.
- `datachannel.ts` — `RTCDataChannel`, its configuration and the read-only
  `priority` getter.
- `rtp.ts` — `RTCRtpSender`, `RTCRtpReceiver`, `RTCRtpTransceiver` and the
  `RTCRtpEncodingParameters` conversion with `priority` and `networkPriority`.
- `sdp.ts` — the private loopback SDP lines (`a=zip-encoding:` and
  `a=zip-datachannel:`) and their parser.
- `bridge.rs` — the host bridge functions and the event pump.
- `types.rs` — `IceBridge`, `IceCandidate`, `IceParameters` and `IceEvent`.

`src/webrtc/index.ts` is one bundle in `scripts/bundles.json`. The module is
installed lazily on first access in page and frame realms, and it runs in the
realm that owns the object.

`RTCRtpSender.getCapabilities(kind)` and `RTCRtpReceiver.getCapabilities(kind)`
return the codec list of `shared/webrtc-codecs.ts`. The Media Capabilities
module imports the same list for `type: 'webrtc'`, so both APIs agree on which
WebRTC codecs are supported.

## Invariants

- The realm owns no socket and no network dependency. Every gather, start,
  candidate and stop call goes to the host through `IceBridge`; the host
  reports candidates, state changes, the selected pair and errors back as
  events.
- `IceBridge::take_event` is drained by `ScriptRealm::pump`. The script queue
  dispatches one event per microtask, so page continuations run between two
  events, in the order the host pushed them.
- `stop()` clears the selected pair synchronously and fires no later event; a
  closed or stopped transport drops any queued event.
- The host owns the sockets, the STUN codec and the role conflict; the realm
  owns the state values (`new`, `gathering`, `checking`, `connected`,
  `complete`, `closed`) and the validation errors (`TypeError`,
  `InvalidStateError`, `SyntaxError`, `OperationError`).

## Limits

The transport covers the `webrtc-ice/` case: one IPv4 loopback host candidate,
STUN Binding checks between transports in the same process and in-band role
conflict. It does not cover IPv6 candidates, STUN/TURN server gathering, TURN
relay, peer-reflexive candidates, check retransmission or media. The WebIDL
metadata for `RTCIceTransport` is not registered with the bindings helper yet.

`RTCPeerConnection` covers only what the two `webrtc-priority/` files drive. It
signals on a private loopback SDP (`a=zip-encoding:`, `a=zip-datachannel:`), not
on JSEP SDP. It has no media transport, no DTLS or SRTP, no ICE gathering on the
peer connection, no `pranswer`, no renegotiation, no rollback after an answer and
no `RTCRtpSender.track`. `RTCDataChannel.priority`, `RTCDataChannelInit.priority`,
`RTCRtpEncodingParameters.priority` (default `low`) and `networkPriority` follow
`webrtc-priority.idl`; an invalid enum value throws `TypeError`. The WebIDL
metadata for the peer connection objects is not registered with the bindings
helper yet, so `idlharness` still rejects them.
