using System;
using System.Runtime.InteropServices;
using System.Threading;

namespace AuraVR.Server.Core;

public class AudioStreamer : IDisposable
{
    private Thread? _thread;
    private volatile bool _running;
    public event Action<byte[], int, int>? OnAudioPcm16;

    public void Start()
    {
        if (_running) return;
        _running = true;
        _thread = new Thread(CaptureLoop) { IsBackground = true, Name = "AuraVR.AudioLoopback" };
        _thread.SetApartmentState(ApartmentState.MTA);
        _thread.Start();
    }

    public void Stop()
    {
        _running = false;
        _thread?.Join(500);
        _thread = null;
    }

    public void Dispose() => Stop();

    private void CaptureLoop()
    {
        IMMDeviceEnumerator? enumerator = null;
        IMMDevice? device = null;
        IAudioClient? audioClient = null;
        IAudioCaptureClient? captureClient = null;
        IntPtr pwfx = IntPtr.Zero;

        try
        {
            enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            int hr = enumerator.GetDefaultAudioEndpoint(0 /* eRender */, 0 /* eConsole */, out device);
            if (hr != 0 || device == null) return;

            var iidAudioClient = typeof(IAudioClient).GUID;
            hr = device.Activate(ref iidAudioClient, 23 /* CLSCTX_ALL */, IntPtr.Zero, out var objClient);
            if (hr != 0 || objClient == null) return;
            audioClient = (IAudioClient)objClient;

            hr = audioClient.GetMixFormat(out pwfx);
            if (hr != 0 || pwfx == IntPtr.Zero) return;

            var wfx = Marshal.PtrToStructure<WAVEFORMATEX>(pwfx);
            int channels = Math.Max(1, (int)wfx.nChannels);
            int sampleRate = Math.Max(8000, (int)wfx.nSamplesPerSec);
            bool isFloat = wfx.wFormatTag == 3 || (wfx.wFormatTag == 0xFFFE && wfx.wBitsPerSample == 32);

            // 20ms buffer, AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000
            long hnsBufferDuration = 200_000;
            hr = audioClient.Initialize(0 /* SHARED */, 0x00020000, hnsBufferDuration, 0, pwfx, Guid.Empty);
            if (hr != 0) return;

            var iidCapture = typeof(IAudioCaptureClient).GUID;
            hr = audioClient.GetService(ref iidCapture, out var objCap);
            if (hr != 0 || objCap == null) return;
            captureClient = (IAudioCaptureClient)objCap;

            audioClient.Start();

            while (_running)
            {
                Thread.Sleep(10);
                while (_running)
                {
                    if (captureClient.GetNextPacketSize(out uint packetFrames) != 0 || packetFrames == 0)
                        break;

                    if (captureClient.GetBuffer(out IntPtr dataPtr, out uint numFrames, out uint flags, out _, out _) != 0)
                        break;

                    try
                    {
                        if (numFrames > 0)
                        {
                            int outChannels = Math.Min(2, channels);
                            byte[] pcm16 = new byte[numFrames * outChannels * 2];
                            bool silent = (flags & 0x2) != 0 || dataPtr == IntPtr.Zero;

                            if (!silent)
                            {
                                ConvertToPcm16(dataPtr, (int)numFrames, channels, outChannels, isFloat, wfx.wBitsPerSample, pcm16);
                            }

                            OnAudioPcm16?.Invoke(pcm16, sampleRate, outChannels);
                        }
                    }
                    finally
                    {
                        captureClient.ReleaseBuffer(numFrames);
                    }
                }
            }

            audioClient.Stop();
        }
        catch
        {
            // Ignore audio device disconnection gracefully
        }
        finally
        {
            if (pwfx != IntPtr.Zero) Marshal.FreeCoTaskMem(pwfx);
            if (captureClient != null) Marshal.ReleaseComObject(captureClient);
            if (audioClient != null) Marshal.ReleaseComObject(audioClient);
            if (device != null) Marshal.ReleaseComObject(device);
            if (enumerator != null) Marshal.ReleaseComObject(enumerator);
        }
    }

    private static unsafe void ConvertToPcm16(IntPtr srcPtr, int frames, int srcCh, int dstCh, bool isFloat, int bitsPerSample, byte[] dstBytes)
    {
        fixed (byte* dstBase = dstBytes)
        {
            short* dst = (short*)dstBase;
            if (isFloat && bitsPerSample == 32)
            {
                float* src = (float*)srcPtr;
                for (int i = 0; i < frames; i++)
                {
                    for (int c = 0; c < dstCh; c++)
                    {
                        float s = src[i * srcCh + Math.Min(c, srcCh - 1)];
                        int v = (int)(Math.Clamp(s, -1f, 1f) * 32767f);
                        dst[i * dstCh + c] = (short)v;
                    }
                }
            }
            else if (bitsPerSample == 16)
            {
                short* src = (short*)srcPtr;
                for (int i = 0; i < frames; i++)
                {
                    for (int c = 0; c < dstCh; c++)
                    {
                        dst[i * dstCh + c] = src[i * srcCh + Math.Min(c, srcCh - 1)];
                    }
                }
            }
        }
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct WAVEFORMATEX
    {
        public ushort wFormatTag;
        public ushort nChannels;
        public uint nSamplesPerSec;
        public uint nAvgBytesPerSec;
        public ushort nBlockAlign;
        public ushort wBitsPerSample;
        public ushort cbSize;
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumeratorComObject { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints(int dataFlow, uint dwStateMask, out IntPtr ppDevices);
        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        [PreserveSig]
        int Activate(ref Guid iid, uint dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioClient
    {
        [PreserveSig]
        int Initialize(int shareMode, uint streamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, [In] Guid audioSessionGuid);
        int GetBufferSize(out uint pNumBufferFrames);
        int GetStreamLatency(out long phnsLatency);
        int GetCurrentPadding(out uint pNumPaddingFrames);
        int IsFormatSupported(int shareMode, IntPtr pFormat, out IntPtr ppClosestMatch);
        [PreserveSig]
        int GetMixFormat(out IntPtr ppDeviceFormat);
        int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);
        [PreserveSig]
        int Start();
        [PreserveSig]
        int Stop();
        int Reset();
        int SetEventHandle(IntPtr eventHandle);
        [PreserveSig]
        int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioCaptureClient
    {
        [PreserveSig]
        int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out uint pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);
        [PreserveSig]
        int ReleaseBuffer(uint numFramesRead);
        [PreserveSig]
        int GetNextPacketSize(out uint pNumFramesInNextPacket);
    }
}
