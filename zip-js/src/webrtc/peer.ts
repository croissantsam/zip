// The minimal `RTCPeerConnection`: loopback offer/answer signaling between two
// peers of the same realm, data-channel in-band negotiation, RTP sender
// parameters for the `webrtc-priority/` cases, and Identity for WebRTC 1.0 for
// the `webrtc-identity/` cases.
//
// Limits (recorded in `docs/conformance/gaps.md` and
// `docs/plan/webrtc-identity-plan.md`): no media transport, no DTLS/SRTP, no
// ICE gathering on this object, no SDP syntax beyond the private loopback lines
// in `sdp.ts`, no pranswer, rollback or renegotiation state checks beyond what
// the pinned cases drive. The IdP proxy runs in a function scope of the page
// realm with its own `location`; it is not a separate worker global yet.

import { createDataChannel, installDataChannel, type DataChannelConfig } from './datachannel';
import {
  brandPeerConnection,
  decodeAssertionResult,
  encodeAssertionResult,
  failureFromThrown,
  requirePeerConnection,
  hostWithoutPort,
  identityDomainOf,
  IdentityFailure,
  installPeerIdentitySurface,
  loadIdentityProvider,
  operationError,
  pageLocation,
  rtcerrorFor,
  RTCIdentityAssertion,
  type IdentityHandle,
  type ParsedAssertionResult,
  validateAssertionWith,
  generateAssertionWith,
} from './identity';
import { LoopbackMediaSession } from './media';
import {
  adaptEncodingToCodec,
  convertSendEncodings,
  defaultEncoding,
  isSupportedScalabilityMode,
  RTCRtpReceiver,
  RTCRtpSender,
  RTCRtpTransceiver,
  type RTCRtpTrackLike,
} from './rtp';
import {
  contentsOf,
  parseChannels,
  parseIdentity,
  parseOfferMedia,
  parseSession,
  serializeAnswer,
  serializeOffer,
  type SessionDescription,
} from './sdp';
import {
  convertPriority,
  defineHandler,
  domError,
  installGlobal,
  randomIceString,
  toUnsigned,
} from './support';

const DIRECTIONS = new Set(['sendrecv', 'sendonly', 'recvonly', 'inactive']);

// The loopback peer registry pairs the two ends of one private SDP session so
// the receiving end can read the sender's live track and parameters in
// `getStats()`. The entry is dropped as soon as both ends are linked.
let peerCounter = 0;
const PEERS_BY_SESSION = new Map<string, RTCPeerConnection[]>();

interface IdentityProviderConfig {
  provider: string;
  protocol: string;
  usernameHint: string | null;
  peerIdentity: string | null;
}

function readDescription(value: unknown, operation: string): SessionDescription {
  if (value === null || typeof value !== 'object') {
    throw new TypeError(
      `Failed to execute '${operation}' on 'RTCPeerConnection': the description is not a dictionary.`,
    );
  }
  const dict = value as Record<string, unknown>;
  const rawType = dict['type'];
  if (
    rawType !== 'offer' &&
    rawType !== 'answer' &&
    rawType !== 'pranswer' &&
    rawType !== 'rollback'
  ) {
    throw new TypeError(
      `Failed to execute '${operation}' on 'RTCPeerConnection': the description type is not valid.`,
    );
  }
  const rawSdp = dict['sdp'];
  const sdp = rawSdp === undefined ? '' : String(rawSdp);
  return { type: rawType, sdp };
}

function readDictionary(value: unknown, member: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object') {
    throw new TypeError(
      `Failed to convert the '${member}' dictionary: the value is not a dictionary.`,
    );
  }
  return value as Record<string, unknown>;
}

export class RTCPeerConnection extends EventTarget {
  signalingState: 'stable' | 'have-local-offer' | 'have-remote-offer' | 'closed';
  connectionState: 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';
  iceConnectionState:
    | 'new'
    | 'checking'
    | 'connected'
    | 'completed'
    | 'disconnected'
    | 'failed'
    | 'closed';
  iceGatheringState: 'new' | 'gathering' | 'complete';
  localDescription: SessionDescription | null;
  remoteDescription: SessionDescription | null;
  __channels: DataChannelConfig[];
  __transceivers: RTCRtpTransceiver[];
  __pendingRemoteChannels: DataChannelConfig[];
  __nextMid: number;
  __cname: string;
  __sessionId: string;
  __remotePeer: RTCPeerConnection | null;
  __mediaSession: LoopbackMediaSession | null;
  __peerIdentityTarget: string | null;
  __identityProvider: IdentityProviderConfig | null;
  __identityAssertion: string | null;
  __identityHandle: IdentityHandle | null;
  __identityHandleKey: string;
  __peerIdentityPromise: Promise<RTCIdentityAssertion>;
  __peerIdentityResolve: ((value: RTCIdentityAssertion) => void) | null;
  __peerIdentityReject: ((reason: unknown) => void) | null;
  __idpLoginUrl: string | null;
  __idpErrorInfo: string | null;

  constructor(configuration?: unknown) {
    super();
    if (
      configuration !== undefined &&
      configuration !== null &&
      typeof configuration !== 'object'
    ) {
      throw new TypeError(
        "Failed to construct 'RTCPeerConnection': the configuration is not a dictionary.",
      );
    }
    this.signalingState = 'stable';
    this.connectionState = 'new';
    this.iceConnectionState = 'new';
    this.iceGatheringState = 'new';
    this.localDescription = null;
    this.remoteDescription = null;
    this.__channels = [];
    this.__transceivers = [];
    this.__pendingRemoteChannels = [];
    this.__nextMid = 0;
    this.__cname = randomIceString(16);
    peerCounter += 1;
    this.__sessionId = `zip-pc-${peerCounter}`;
    this.__remotePeer = null;
    this.__mediaSession = null;
    brandPeerConnection(this);
    this.__peerIdentityTarget = null;
    if (configuration !== undefined && configuration !== null) {
      const rawPeer = (configuration as Record<string, unknown>)['peerIdentity'];
      if (rawPeer !== undefined) {
        // DOMString conversion: a throwing getter or toString propagates.
        this.__peerIdentityTarget = String(rawPeer);
      }
    }
    this.__identityProvider = null;
    this.__identityAssertion = null;
    this.__identityHandle = null;
    this.__identityHandleKey = '';
    this.__idpLoginUrl = null;
    this.__idpErrorInfo = null;
    this.__peerIdentityPromise = Promise.resolve(new RTCIdentityAssertion('', ''));
    this.__peerIdentityResolve = null;
    this.__peerIdentityReject = null;
    this.__resetPeerIdentity();
  }

  // Replaces the `peerIdentity` promise with a fresh unresolved instance. The
  // page keeps the old promise object, so its rejection stays observable.
  __resetPeerIdentity(): void {
    let resolve: ((value: RTCIdentityAssertion) => void) | null = null;
    let reject: ((reason: unknown) => void) | null = null;
    const promise = new Promise<RTCIdentityAssertion>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    void promise.catch(() => {});
    this.__peerIdentityPromise = promise;
    this.__peerIdentityResolve = resolve;
    this.__peerIdentityReject = reject;
  }

  __applyFailureFields(failure: IdentityFailure): void {
    if (failure.loginUrl !== null) this.__idpLoginUrl = failure.loginUrl;
    if (failure.errorInfo !== null) this.__idpErrorInfo = failure.errorInfo;
  }

  __loadProviderFor(provider: string, protocol: string): IdentityHandle {
    const key = `${provider}\u001f${protocol}`;
    if (this.__identityHandle !== null && this.__identityHandleKey === key) {
      return this.__identityHandle;
    }
    const handle = loadIdentityProvider(provider, protocol);
    this.__identityHandle = handle;
    this.__identityHandleKey = key;
    return handle;
  }

  setIdentityProvider(provider: unknown, options?: unknown): void {
    requirePeerConnection(this, 'setIdentityProvider');
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'setIdentityProvider' on 'RTCPeerConnection': 1 argument required, but only 0 present.",
      );
    }
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setIdentityProvider' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    const providerText = String(provider);
    const dict = readDictionary(options, 'RTCIdentityProviderOptions');
    const protocol = dict['protocol'] === undefined ? 'default' : String(dict['protocol']);
    const usernameHint =
      dict['usernameHint'] === undefined || dict['usernameHint'] === null
        ? null
        : String(dict['usernameHint']);
    const peerIdentity =
      dict['peerIdentity'] === undefined || dict['peerIdentity'] === null
        ? null
        : String(dict['peerIdentity']);
    const previous = this.__identityProvider;
    if (
      previous !== null &&
      previous.provider === providerText &&
      previous.protocol === protocol &&
      previous.usernameHint === usernameHint &&
      previous.peerIdentity === peerIdentity
    ) {
      return;
    }
    this.__identityProvider = {
      provider: providerText,
      protocol,
      usernameHint,
      peerIdentity,
    };
    // A provider change discards the stored assertion and its loaded proxy.
    this.__identityAssertion = null;
    this.__identityHandle = null;
    this.__identityHandleKey = '';
  }

  getConfiguration(): Record<string, unknown> {
    const config: Record<string, unknown> = {};
    if (this.__peerIdentityTarget !== null) {
      config['peerIdentity'] = this.__peerIdentityTarget;
    }
    return config;
  }

  async __generateIdentity(contents: string): Promise<ParsedAssertionResult> {
    const provider = this.__identityProvider;
    if (provider === null) {
      throw operationError('no identity provider is set');
    }
    let handle: IdentityHandle;
    try {
      handle = this.__loadProviderFor(provider.provider, provider.protocol);
    } catch (error) {
      const failure = failureFromThrown(error);
      this.__applyFailureFields(failure);
      throw failure;
    }
    const options: Record<string, unknown> = { protocol: provider.protocol };
    if (provider.usernameHint !== null) options['usernameHint'] = provider.usernameHint;
    const peers = provider.peerIdentity ?? this.__peerIdentityTarget;
    if (peers !== null) options['peerIdentity'] = peers;
    const location = pageLocation();
    try {
      return await generateAssertionWith(handle, contents, location.origin, options);
    } catch (error) {
      const failure = failureFromThrown(error);
      // The IdP builds its login URL from the origin argument of generation;
      // the identity error carries it on the IdP origin.
      if (
        failure.loginUrl !== null &&
        location.origin !== '' &&
        handle.origin !== location.origin &&
        failure.loginUrl.startsWith(location.origin)
      ) {
        failure.loginUrl = handle.origin + failure.loginUrl.slice(location.origin.length);
      }
      this.__applyFailureFields(failure);
      throw failure;
    }
  }

  async getIdentityAssertion(): Promise<string> {
    requirePeerConnection(this, 'getIdentityAssertion');
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'getIdentityAssertion' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    if (this.__identityProvider === null) {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'getIdentityAssertion' on 'RTCPeerConnection': no identity provider is set.",
      );
    }
    if (this.__identityAssertion !== null) return this.__identityAssertion;
    try {
      const result = await this.__generateIdentity(contentsOf(''));
      const encoded = encodeAssertionResult(result);
      this.__identityAssertion = encoded;
      return encoded;
    } catch (error) {
      if (error instanceof IdentityFailure) {
        if (error.kind === 'invalid') {
          throw operationError('The identity provider returned an invalid assertion result.');
        }
        throw rtcerrorFor(error);
      }
      throw error;
    }
  }

  createDataChannel(label: string, init?: unknown): RTCDataChannelObject {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    const labelText = String(label);
    if (labelText.length > 65535) {
      throw new TypeError(
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': the label is too long.",
      );
    }
    const dict = readDictionary(init, 'RTCDataChannelInit');
    const ordered = dict['ordered'] === undefined ? true : Boolean(dict['ordered']);
    const maxPacketLifeTime =
      dict['maxPacketLifeTime'] === undefined
        ? null
        : toUnsigned(dict['maxPacketLifeTime'], 65535, 'maxPacketLifeTime');
    const maxRetransmits =
      dict['maxRetransmits'] === undefined
        ? null
        : toUnsigned(dict['maxRetransmits'], 65535, 'maxRetransmits');
    if (maxPacketLifeTime !== null && maxRetransmits !== null) {
      throw new TypeError(
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': maxPacketLifeTime and maxRetransmits cannot both be set.",
      );
    }
    const protocol = dict['protocol'] === undefined ? '' : String(dict['protocol']);
    if (protocol.length > 65535) {
      throw new TypeError(
        "Failed to execute 'createDataChannel' on 'RTCPeerConnection': the protocol is too long.",
      );
    }
    const negotiated = dict['negotiated'] === undefined ? false : Boolean(dict['negotiated']);
    const priority =
      dict['priority'] === undefined ? 'low' : convertPriority(dict['priority'], 'priority');
    const id = dict['id'] === undefined ? null : toUnsigned(dict['id'], 65535, 'id');
    const config: DataChannelConfig = {
      label: labelText,
      ordered,
      maxPacketLifeTime,
      maxRetransmits,
      protocol,
      negotiated,
      id,
      priority,
    };
    this.__channels.push(config);
    return createDataChannel(config);
  }

  addTransceiver(trackOrKind: unknown, init?: unknown): RTCRtpTransceiver {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'addTransceiver' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    let kind: string;
    let track: RTCRtpTrackLike | null = null;
    if (typeof trackOrKind === 'string') {
      kind = trackOrKind;
    } else if (
      trackOrKind !== null &&
      typeof trackOrKind === 'object' &&
      typeof (trackOrKind as Record<string, unknown>)['kind'] === 'string'
    ) {
      kind = String((trackOrKind as Record<string, unknown>)['kind']);
      track = trackOrKind as RTCRtpTrackLike;
    } else {
      throw new TypeError(
        "Failed to execute 'addTransceiver' on 'RTCPeerConnection': parameter 1 is not a media kind or a track.",
      );
    }
    if (kind !== 'audio' && kind !== 'video') {
      throw new TypeError(
        "Failed to execute 'addTransceiver' on 'RTCPeerConnection': the media kind is not 'audio' or 'video'.",
      );
    }
    const dict = readDictionary(init, 'RTCRtpTransceiverInit');
    const rawDirection = dict['direction'];
    const direction = rawDirection === undefined ? 'sendrecv' : String(rawDirection);
    if (!DIRECTIONS.has(direction)) {
      throw new TypeError(
        "Failed to execute 'addTransceiver' on 'RTCPeerConnection': the direction is not valid.",
      );
    }
    const encodings = convertSendEncodings(dict['sendEncodings']);
    for (const encoding of encodings) {
      if (
        encoding.scalabilityMode !== undefined &&
        !isSupportedScalabilityMode(encoding.scalabilityMode)
      ) {
        throw operationError(
          "Failed to execute 'addTransceiver' on 'RTCPeerConnection': the scalabilityMode is not supported.",
        );
      }
    }
    const mid = String(this.__nextMid);
    this.__nextMid += 1;
    const sender = new RTCRtpSender(kind, encodings, this.__cname, track);
    const receiver = new RTCRtpReceiver(kind);
    const transceiver = new RTCRtpTransceiver(kind, mid, sender, receiver, direction);
    this.__transceivers.push(transceiver);
    return transceiver;
  }

  getTransceivers(): RTCRtpTransceiver[] {
    return this.__transceivers.slice();
  }

  getSenders(): RTCRtpSender[] {
    return this.__transceivers.map((transceiver) => transceiver.sender);
  }

  async createOffer(options?: unknown): Promise<SessionDescription> {
    void options;
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'createOffer' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    let identity: string | null = null;
    if (this.__identityProvider !== null) {
      try {
        const result = await this.__generateIdentity(contentsOf(''));
        identity = encodeAssertionResult(result);
        this.__identityAssertion = identity;
      } catch (error) {
        const failure = error instanceof IdentityFailure ? error : failureFromThrown(error);
        this.__applyFailureFields(failure);
        throw operationError(
          "Failed to execute 'createOffer' on 'RTCPeerConnection': the identity assertion request failed.",
        );
      }
    }
    this.__registerSession(this.__sessionId);
    return {
      type: 'offer',
      sdp: serializeOffer(this.__channels, this.__transceivers, identity, this.__sessionId),
    };
  }

  async createAnswer(options?: unknown): Promise<SessionDescription> {
    void options;
    if (this.signalingState !== 'have-remote-offer' || this.remoteDescription === null) {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'createAnswer' on 'RTCPeerConnection': there is no remote offer.",
      );
    }
    let identity: string | null = null;
    if (this.__identityProvider !== null) {
      try {
        const result = await this.__generateIdentity(contentsOf(this.remoteDescription.sdp));
        identity = encodeAssertionResult(result);
        this.__identityAssertion = identity;
      } catch (error) {
        const failure = error instanceof IdentityFailure ? error : failureFromThrown(error);
        this.__applyFailureFields(failure);
        throw operationError(
          "Failed to execute 'createAnswer' on 'RTCPeerConnection': the identity assertion request failed.",
        );
      }
    }
    const session = parseSession(this.remoteDescription.sdp);
    return { type: 'answer', sdp: serializeAnswer(this.remoteDescription.sdp, identity, session) };
  }

  async setLocalDescription(description?: unknown): Promise<void> {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    const next = readDescription(description, 'setLocalDescription');
    if (next.type === 'offer') {
      if (this.signalingState === 'have-remote-offer') {
        throw domError(
          'InvalidStateError',
          "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the signaling state is not valid for an offer.",
        );
      }
      this.localDescription = next;
      this.signalingState = 'have-local-offer';
      return;
    }
    if (next.type === 'answer') {
      if (this.signalingState !== 'have-remote-offer') {
        throw domError(
          'InvalidStateError',
          "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': the signaling state is not valid for an answer.",
        );
      }
      this.localDescription = next;
      this.signalingState = 'stable';
      if (this.remoteDescription !== null) {
        const session = parseSession(this.remoteDescription.sdp);
        if (session !== null) this.__registerSession(session);
      }
      this.__applyCodecPreferences();
      this.__becomeConnected();
      this.__queueRemoteChannels();
      return;
    }
    if (next.type === 'rollback') {
      this.localDescription = null;
      this.signalingState = 'stable';
      return;
    }
    throw domError(
      'NotSupportedError',
      "Failed to execute 'setLocalDescription' on 'RTCPeerConnection': pranswer is not implemented.",
    );
  }

  async setRemoteDescription(description?: unknown): Promise<void> {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    const next = readDescription(description, 'setRemoteDescription');
    if (next.type === 'offer') {
      this.remoteDescription = next;
      this.signalingState = 'have-remote-offer';
      const session = parseSession(next.sdp);
      if (session !== null) this.__registerSession(session);
      this.__acceptRemoteOfferMedia(next.sdp);
      this.__pendingRemoteChannels.push(...parseChannels(next.sdp));
      const encoded = parseIdentity(next.sdp);
      if (encoded !== null) {
        const hasTarget = this.__peerIdentityTarget !== null;
        const validation = this.__validateIdentity(encoded, next.sdp, hasTarget);
        // The home promise of `peerIdentity` is always handled here; the page
        // still reads its rejection through the promise object it kept.
        void validation.catch(() => {});
        if (hasTarget) {
          await validation;
        }
      }
      return;
    }
    if (next.type === 'answer') {
      if (this.signalingState !== 'have-local-offer') {
        throw domError(
          'InvalidStateError',
          "Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': the signaling state is not valid for an answer.",
        );
      }
      this.remoteDescription = next;
      this.signalingState = 'stable';
      const session = parseSession(next.sdp);
      if (session !== null) this.__registerSession(session);
      this.__becomeConnected();
      return;
    }
    if (next.type === 'rollback') {
      this.remoteDescription = null;
      this.signalingState = 'stable';
      this.__pendingRemoteChannels = [];
      return;
    }
    throw domError(
      'NotSupportedError',
      "Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': pranswer is not implemented.",
    );
  }

  // Decodes and validates one `a=identity:` assertion of a remote offer.
  //
  // With a target peer identity the caller awaits this method and gets the
  // mapped error. Without a target, `setRemoteDescription` succeeds at once:
  // the old `peerIdentity` promise rejects and a fresh unresolved promise
  // replaces it, so a later offer can validate.
  async __validateIdentity(encoded: string, sdp: string, hasTarget: boolean): Promise<void> {
    try {
      if (this.signalingState === 'closed') return;
      const decoded = decodeAssertionResult(encoded);
      if (decoded === null) throw new IdentityFailure('invalid');
      const handle = this.__loadProviderFor(decoded.idp.domain, decoded.idp.protocol);
      const location = pageLocation();
      const validation = await validateAssertionWith(handle, decoded.assertion, location.origin);
      if (identityDomainOf(validation.identity) !== hostWithoutPort(decoded.idp.domain)) {
        throw new IdentityFailure('invalid');
      }
      if (validation.contents !== contentsOf(sdp)) {
        throw new IdentityFailure('contents');
      }
      if (
        hasTarget &&
        this.__peerIdentityTarget !== null &&
        validation.identity !== this.__peerIdentityTarget
      ) {
        throw new IdentityFailure('invalid');
      }
      this.__peerIdentityTarget = validation.identity;
      const assertion = new RTCIdentityAssertion(decoded.idp.domain, validation.identity);
      const resolve = this.__peerIdentityResolve;
      this.__peerIdentityResolve = null;
      this.__peerIdentityReject = null;
      if (resolve !== null) resolve(assertion);
    } catch (error) {
      const failure = error instanceof IdentityFailure ? error : failureFromThrown(error);
      this.__applyFailureFields(failure);
      const peerError =
        failure.kind === 'invalid' || failure.kind === 'contents'
          ? operationError('Failed to validate the remote identity assertion.')
          : rtcerrorFor(failure);
      const reject = this.__peerIdentityReject;
      this.__peerIdentityResolve = null;
      this.__peerIdentityReject = null;
      if (reject !== null) reject(peerError);
      if (!hasTarget) {
        this.__resetPeerIdentity();
      }
      if (failure.kind === 'contents') {
        throw domError(
          'IdpError',
          'The validated identity contents do not match the remote description.',
        );
      }
      throw peerError;
    }
  }

  async addIceCandidate(candidate?: unknown): Promise<void> {
    void candidate;
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'addIceCandidate' on 'RTCPeerConnection': the connection is closed.",
      );
    }
  }

  close(): void {
    if (this.signalingState === 'closed') return;
    this.signalingState = 'closed';
    this.connectionState = 'closed';
    this.iceConnectionState = 'closed';
    this.iceGatheringState = 'complete';
    this.__channels = [];
    this.__pendingRemoteChannels = [];
    this.__remotePeer = null;
    this.__mediaSession = null;
    const peers = PEERS_BY_SESSION.get(this.__sessionId);
    if (peers !== undefined) {
      const rest = peers.filter((peer) => peer !== this);
      if (rest.length === 0) {
        PEERS_BY_SESSION.delete(this.__sessionId);
      } else {
        PEERS_BY_SESSION.set(this.__sessionId, rest);
      }
    }
  }

  // Links the two ends of one loopback SDP session. The first end registers
  // when it creates an offer, the second when it applies that offer, so the
  // entry can be dropped at once.
  __registerSession(session: string): void {
    if (this.__remotePeer !== null) return;
    const peers = PEERS_BY_SESSION.get(session);
    if (peers === undefined) {
      PEERS_BY_SESSION.set(session, [this]);
      return;
    }
    const other = peers.find((peer) => peer !== this);
    if (other === undefined) return;
    this.__remotePeer = other;
    other.__remotePeer = this;
    PEERS_BY_SESSION.delete(session);
  }

  // A loopback peer with both descriptions applied is connected.
  __becomeConnected(): void {
    if (
      this.connectionState !== 'new' ||
      this.signalingState !== 'stable' ||
      this.localDescription === null ||
      this.remoteDescription === null
    ) {
      return;
    }
    this.connectionState = 'connected';
    this.iceConnectionState = 'connected';
    this.iceGatheringState = 'complete';
    void Promise.resolve().then(() => {
      if (this.signalingState === 'closed') return;
      this.dispatchEvent(new Event('icegatheringstatechange'));
      this.dispatchEvent(new Event('iceconnectionstatechange'));
      this.dispatchEvent(new Event('connectionstatechange'));
    });
  }

  __videoSender(): RTCRtpSender | null {
    for (const transceiver of this.__transceivers) {
      const track = transceiver.sender.__track;
      if (track !== null && track.kind === 'video') return transceiver.sender;
    }
    return null;
  }

  // The virtual inbound report of the negotiated loopback video stream. The
  // sender's live track and parameters drive the reported profile.
  async getStats(): Promise<Map<string, Record<string, unknown>>> {
    if (this.signalingState === 'closed') {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'getStats' on 'RTCPeerConnection': the connection is closed.",
      );
    }
    if (this.__mediaSession === null) {
      this.__mediaSession = new LoopbackMediaSession(
        () => this.__remotePeer?.__videoSender() ?? null,
      );
    }
    return this.__mediaSession.report();
  }

  // Creates the remote transceivers of an offer and queues one `track` event
  // per media line. The receiver track borrows the sender track's live source
  // so the loopback video element draws the sender's frames.
  __acceptRemoteOfferMedia(sdp: string): void {
    for (const entry of parseOfferMedia(sdp)) {
      const mid = entry.mid;
      let source: { width?: number; height?: number } | null = null;
      if (this.__remotePeer !== null) {
        const remote = this.__remotePeer.__transceivers.find((t) => t.mid === mid);
        source = remote?.sender.__track?._source ?? null;
      }
      const sender = new RTCRtpSender(entry.kind, [defaultEncoding()], this.__cname, null);
      const receiver = new RTCRtpReceiver(entry.kind, source);
      const direction = entry.direction === '' ? 'sendrecv' : entry.direction;
      const transceiver = new RTCRtpTransceiver(entry.kind, mid, sender, receiver, direction);
      this.__transceivers.push(transceiver);
      const track = receiver.track;
      void Promise.resolve().then(() => {
        if (this.signalingState === 'closed') return;
        const event = new Event('track');
        Object.defineProperty(event, 'track', {
          value: track,
          enumerable: true,
          configurable: true,
        });
        Object.defineProperty(event, 'receiver', {
          value: receiver,
          enumerable: true,
          configurable: true,
        });
        Object.defineProperty(event, 'transceiver', {
          value: transceiver,
          enumerable: true,
          configurable: true,
        });
        Object.defineProperty(event, 'streams', {
          value: [],
          enumerable: true,
          configurable: true,
        });
        this.dispatchEvent(event);
      });
    }
  }

  // Applies the receiver codec preference to the matching remote sender when
  // the answer is set. A sender scalability mode the chosen codec cannot do is
  // replaced by a mode of that codec.
  __applyCodecPreferences(): void {
    if (this.__remotePeer === null) return;
    for (const transceiver of this.__transceivers) {
      if (transceiver.__codecPreferences.length === 0) continue;
      const preferred = transceiver.__codecPreferences[0];
      if (preferred === undefined) continue;
      const remote = this.__remotePeer.__transceivers.find((t) => t.mid === transceiver.mid);
      if (remote === undefined) continue;
      for (const encoding of remote.sender.__encodings) {
        adaptEncodingToCodec(encoding, preferred);
      }
    }
  }

  // Delivers the remote channels of the offer once the answer is set, on a
  // microtask so the negotiation promise settles first.
  __queueRemoteChannels(): void {
    const pending = this.__pendingRemoteChannels.splice(0);
    if (pending.length === 0) return;
    void Promise.resolve().then(() => {
      if (this.signalingState === 'closed') return;
      for (const config of pending) {
        const channel = createDataChannel(config);
        const event = new Event('datachannel');
        Object.defineProperty(event, 'channel', {
          value: channel,
          enumerable: true,
          configurable: true,
        });
        this.dispatchEvent(event);
      }
    });
  }
}

// The channel type of this module, aliased so the global WebIDL name stays
// free for the installed interface.
type RTCDataChannelObject = ReturnType<typeof createDataChannel>;

defineHandler(RTCPeerConnection.prototype, 'ondatachannel', 'datachannel');
defineHandler(RTCPeerConnection.prototype, 'ontrack', 'track');
defineHandler(RTCPeerConnection.prototype, 'onicecandidate', 'icecandidate');
defineHandler(RTCPeerConnection.prototype, 'onnegotiationneeded', 'negotiationneeded');
defineHandler(RTCPeerConnection.prototype, 'onsignalingstatechange', 'signalingstatechange');
defineHandler(
  RTCPeerConnection.prototype,
  'oniceconnectionstatechange',
  'iceconnectionstatechange',
);
defineHandler(RTCPeerConnection.prototype, 'onicegatheringstatechange', 'icegatheringstatechange');
defineHandler(RTCPeerConnection.prototype, 'onconnectionstatechange', 'connectionstatechange');

export function installPeerConnection(): void {
  installDataChannel();
  installPeerIdentitySurface(RTCPeerConnection.prototype);
  installGlobal('RTCPeerConnection', RTCPeerConnection);
  installGlobal('RTCRtpSender', RTCRtpSender);
  installGlobal('RTCRtpReceiver', RTCRtpReceiver);
  installGlobal('RTCRtpTransceiver', RTCRtpTransceiver);
}
