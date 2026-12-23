// The WebRTC codec list shared by `RTCRtpSender`/`RTCRtpReceiver.getCapabilities`
// and the Media Capabilities answers for `type: 'webrtc'`. One list keeps the
// two APIs in agreement: a codec that `getCapabilities` reports is exactly a
// codec that `decodingInfo`/`encodingInfo` report as supported.

export type RtpKind = 'audio' | 'video';

export interface RtpCodec {
  mimeType: string;
  clockRate: number;
  channels?: number;
}

export const RTP_CODECS: Record<RtpKind, RtpCodec[]> = {
  audio: [{ mimeType: 'audio/opus', clockRate: 48000, channels: 2 }],
  video: [
    { mimeType: 'video/VP8', clockRate: 90000 },
    { mimeType: 'video/VP9', clockRate: 90000 },
  ],
};

// Returns the `RTCRtpCapabilities` dictionary of one kind.
export function rtpCapabilities(kind: unknown): { codecs: RtpCodec[] } {
  if (kind !== 'audio' && kind !== 'video') {
    throw new TypeError(
      `Failed to execute 'getCapabilities': '${String(kind)}' is not a valid RTCRtpKind.`,
    );
  }
  return { codecs: RTP_CODECS[kind].map((codec) => ({ ...codec })) };
}

// Tells whether a normalized media type essence is a WebRTC codec of `kind`.
export function isWebrtcCodec(kind: RtpKind, essence: string): boolean {
  return RTP_CODECS[kind].some((codec) => codec.mimeType.toLowerCase() === essence);
}
