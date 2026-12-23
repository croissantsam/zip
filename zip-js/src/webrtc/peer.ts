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
import { convertSendEncodings, RTCRtpReceiver, RTCRtpSender, RTCRtpTransceiver } from './rtp';
import {
  contentsOf,
  parseChannels,
  parseIdentity,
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
    if (typeof trackOrKind === 'string') {
      kind = trackOrKind;
    } else if (
      trackOrKind !== null &&
      typeof trackOrKind === 'object' &&
      typeof (trackOrKind as Record<string, unknown>)['kind'] === 'string'
    ) {
      kind = String((trackOrKind as Record<string, unknown>)['kind']);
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
    const mid = String(this.__nextMid);
    this.__nextMid += 1;
    const sender = new RTCRtpSender(kind, encodings, this.__cname);
    const receiver = new RTCRtpReceiver(kind);
    const transceiver = new RTCRtpTransceiver(kind, mid, sender, receiver, direction);
    this.__transceivers.push(transceiver);
    return transceiver;
  }

  getTransceivers(): RTCRtpTransceiver[] {
    return this.__transceivers.slice();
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
    return {
      type: 'offer',
      sdp: serializeOffer(this.__channels, this.__transceivers, identity),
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
    return { type: 'answer', sdp: serializeAnswer(this.remoteDescription.sdp, identity) };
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
}
