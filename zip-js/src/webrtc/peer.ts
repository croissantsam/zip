// The minimal `RTCPeerConnection`: loopback offer/answer signaling between two
// peers of the same realm, data-channel in-band negotiation and RTP sender
// parameters for the `webrtc-priority/` cases.
//
// Limits (recorded in `docs/conformance/gaps.md` and
// `docs/plan/webrtc-priority-plan.md`): no media transport, no DTLS/SRTP, no
// ICE gathering on this object, no SDP syntax beyond the private loopback lines
// in `sdp.ts`, no pranswer, rollback or renegotiation state checks beyond what
// the two priority cases drive.

import { createDataChannel, installDataChannel, type DataChannelConfig } from './datachannel';
import { convertSendEncodings, RTCRtpReceiver, RTCRtpSender, RTCRtpTransceiver } from './rtp';
import { parseChannels, serializeAnswer, serializeOffer, type SessionDescription } from './sdp';
import {
  convertPriority,
  defineHandler,
  domError,
  installGlobal,
  randomIceString,
  toUnsigned,
} from './support';

const DIRECTIONS = new Set(['sendrecv', 'sendonly', 'recvonly', 'inactive']);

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
    return { type: 'offer', sdp: serializeOffer(this.__channels, this.__transceivers) };
  }

  async createAnswer(options?: unknown): Promise<SessionDescription> {
    void options;
    if (this.signalingState !== 'have-remote-offer' || this.remoteDescription === null) {
      throw domError(
        'InvalidStateError',
        "Failed to execute 'createAnswer' on 'RTCPeerConnection': there is no remote offer.",
      );
    }
    return { type: 'answer', sdp: serializeAnswer(this.remoteDescription.sdp) };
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
  installGlobal('RTCPeerConnection', RTCPeerConnection);
}
