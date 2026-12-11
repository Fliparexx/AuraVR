// WebView passes binary packets directly to the native TLS connection.
export class AndroidViewerSocket {
  constructor(bridge) {
    this.bridge = bridge;
    this.readyState = 0;
    this.bufferedAmount = 0;
    bridge.onmessage = ({ data }) => {
      if (data === '@opened') {
        this.readyState = 1;
        this.onopen?.();
      } else if (data === '@closed') {
        this.readyState = 3;
        this.bufferedAmount = 0;
        this.onclose?.();
      } else if (typeof data === 'string' && data.startsWith('@sent:')) {
        this.bufferedAmount = Math.max(0, this.bufferedAmount - Number(data.slice(6)));
      } else {
        try { this.onmessage?.({ data }); }
        finally { bridge.postMessage('@ack'); }
      }
    };
    bridge.postMessage('@open');
  }

  send(data) {
    if (this.readyState !== 1) return;
    if (ArrayBuffer.isView(data))
      data = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    if (data instanceof ArrayBuffer) this.bufferedAmount += data.byteLength;
    this.bridge.postMessage(data);
  }
}
