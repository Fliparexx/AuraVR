using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Numerics;
using System.Runtime.InteropServices;

namespace AuraVR.Server.Core;

[StructLayout(LayoutKind.Sequential)]
public struct NativeHandState
{
    public uint Flags;
    public float X, Y, Z;
    public float Qx, Qy, Qz, Qw;
    public float StickX, StickY;
}

internal sealed class CameraHandTracking
{
    public const int LegacyPacketSize = 84;
    public const int PacketSize = 92;
    private const int HistoryCapacity = 48;
    private const uint Tracked = 1;
    private const uint ButtonMask = 0x3ff;
    internal const uint OpticalPosition = 0x400;
    internal const uint DistantRotation = 0x800;
    // Internal IPC only. Rotation and position axes are already in SteamVR space.
    // The driver adds the HMD translation after hand filtering and prediction.
    internal const uint HeadRelative = 0x1000;
    private readonly record struct HeadSample(double ArrivalMs, double SensorMs, Vector3 Position, Quaternion Rotation);
    private readonly Queue<HeadSample> _headHistory = new(HistoryCapacity);
    private readonly HandMotion[] _motion = [new(), new()];
    private HeadSample _latestHead;
    private double _lastMotionTime = double.NaN;
    private double _frameIntervalMs;
    private bool _enabled;
    internal int PublishedMask { get; private set; }
    internal long PublishedCount { get; private set; }
    internal double PublishedAtMs { get; private set; } = double.NegativeInfinity;
    private readonly int[] _missed = [3, 3];

    // A Wi-Fi gap or one empty result does not give the webcam permission
    // to take a controller. Require the phone to actually report a loss.
    internal int ReservedHands(double now) => now - PublishedAtMs >= 5000 ? 0 :
        PublishedMask | (_missed[0] < 3 ? 1 : 0) | (_missed[1] < 3 ? 2 : 0);

    private static double NowMs => Stopwatch.GetTimestamp() * (1000.0 / Stopwatch.Frequency);

    public void AddHeadPose(HeadPoseOutput pose, double sensorTimeMs)
    {
        if (_headHistory.Count == HistoryCapacity) _headHistory.Dequeue();
        _latestHead = new HeadSample(NowMs, sensorTimeMs, pose.Position, pose.Rotation);
        _headHistory.Enqueue(_latestHead);
    }

    // The spatial provider supplies optical-camera samples instead of the
    // legacy head origin. Do not interpolate across the origin change.
    public void ClearViewHistory() => _headHistory.Clear();

    public void Receive(ReadOnlySpan<byte> packet, bool relativeToHead = false)
    {
        if (packet[1] == 0)
        {
            Disable();
            return;
        }
        if (packet[1] != 1 || _headHistory.Count == 0) return;

        int ageMs = BitConverter.ToUInt16(packet[2..4]);
        if (ageMs > 320) return;
        double now = NowMs;
        double sampleTime = now - ageMs;
        double captureTime = packet.Length == PacketSize ? BitConverter.ToDouble(packet[84..92]) : double.NaN;

        // Camera and gyroscope share the browser clock. Arrival times remain a
        // fallback for older viewers. Keep the last pose when a stationary
        // phone stops emitting orientation events.
        bool useCaptureTime = double.IsFinite(captureTime) && double.IsFinite(_latestHead.SensorMs) &&
            captureTime >= _latestHead.SensorMs - 350 && captureTime <= _latestHead.SensorMs + 75;
        var (position, rotation) = PoseAt(useCaptureTime ? captureTime : sampleTime, useCaptureTime);
        double motionTime = double.IsFinite(captureTime) && captureTime >= 0 ? captureTime : sampleTime;
        PublishHands(packet, position, rotation, motionTime, now, (uint)ageMs, relativeToHead);
    }

    public bool ReceiveVio(ReadOnlySpan<byte> packet, VioCaptureTimeline timeline, double now)
    {
        if (packet.Length != PacketSize || packet[1] != 2) return false;
        var capture = BitConverter.ToDouble(packet[84..92]);
        if (double.IsFinite(_lastMotionTime) && capture <= _lastMotionTime ||
            !timeline.TryGet(capture, now, out var frame)) return false;

        // Inference time in the viewer excludes Android capture, transfer and
        // decode. The pose's server-side timestamp covers the complete pipeline.
        uint age = (uint)Math.Max(now - frame.LocalCaptureMs, BitConverter.ToUInt16(packet[2..4]));
        if (age > VioCaptureTimeline.MaxHandAgeMs) return false;
        PublishHands(packet, frame.Camera.Position, frame.Camera.Rotation, capture, now, age);
        return true;
    }

    private void PublishHands(ReadOnlySpan<byte> packet, Vector3 position, Quaternion rotation,
        double motionTime, double now, uint ageMs, bool relativeToHead = false)
    {
        // Webcam translation is an estimate of the whole player's displacement.
        // Feeding it into the palm filter turns a torso correction into hand velocity.
        var origin = relativeToHead ? Vector3.Zero : position;
        var left = ReadHand(packet[4..44], origin, rotation);
        var right = ReadHand(packet[44..84], origin, rotation);
        if (relativeToHead)
        {
            CountMisses(0, left.Flags);
            CountMisses(1, right.Flags);
        }
        FilterHands(ref left, ref right, motionTime, now);
        if (relativeToHead)
        {
            if ((left.Flags & Tracked) != 0) left.Flags |= HeadRelative;
            if ((right.Flags & Tracked) != 0) right.Flags |= HeadRelative;
        }
        NativeBridge.AuraVR_UpdateHandsAt(1, in left, in right, ageMs);
        PublishedMask = (int)((left.Flags & Tracked) | ((right.Flags & Tracked) << 1));
        PublishedCount++;
        PublishedAtMs = now;
        _enabled = true;
    }

    private void CountMisses(int side, uint flags)
    {
        if ((flags & (Tracked | OpticalPosition)) == Tracked) _missed[side] = 0;
        else if (_missed[side] < 3) _missed[side]++;
    }

    internal void FilterHands(ref NativeHandState left, ref NativeHandState right, double motionTime, double now)
    {
        // Both hands share the camera cadence. Their observations and motion state are independent.
        double interval = motionTime - _lastMotionTime;
        if (interval is >= 15 and <= 280)
            _frameIntervalMs = _frameIntervalMs == 0 ? interval : _frameIntervalMs + (interval - _frameIntervalMs) * .25;
        else if (interval > 500 || interval < 0) _frameIntervalMs = 0;
        _lastMotionTime = motionTime;
        _motion[0].Filter(ref left, motionTime, now, _frameIntervalMs);
        _motion[1].Filter(ref right, motionTime, now, _frameIntervalMs);
    }

    public void Reset(bool keepConnection = false)
    {
        if (keepConnection && _enabled)
        {
            var empty = new NativeHandState();
            NativeBridge.AuraVR_UpdateHands(1, in empty, in empty);
            ResetMotion();
        }
        else Disable();
        _headHistory.Clear();
    }

    private void Disable()
    {
        if (!_enabled) return;
        var empty = new NativeHandState();
        NativeBridge.AuraVR_UpdateHands(0, in empty, in empty);
        ResetMotion();
        _enabled = false;
    }

    private void ResetMotion()
    {
        PublishedMask = 0;
        _missed[0] = _missed[1] = 3;
        PublishedAtMs = double.NegativeInfinity;
        foreach (var motion in _motion) motion.Reset();
        _lastMotionTime = double.NaN;
        _frameIntervalMs = 0;
    }

    private (Vector3 Position, Quaternion Rotation) PoseAt(double time, bool sensorClock)
    {
        HeadSample before = default;
        double beforeTime = double.NaN;
        foreach (var after in _headHistory)
        {
            double afterTime = sensorClock ? after.SensorMs : after.ArrivalMs;
            if (!double.IsFinite(afterTime) || afterTime <= beforeTime) continue;
            if (afterTime >= time)
            {
                if (double.IsNaN(beforeTime)) return (after.Position, after.Rotation);
                float fraction = (float)((time - beforeTime) / (afterTime - beforeTime));
                return (Vector3.Lerp(before.Position, after.Position, fraction),
                    Quaternion.Slerp(before.Rotation, after.Rotation, fraction));
            }
            before = after;
            beforeTime = afterTime;
        }
        return (_latestHead.Position, _latestHead.Rotation);
    }

    internal static NativeHandState ReadHand(ReadOnlySpan<byte> bytes, Vector3 headPosition, Quaternion headRotation)
    {
        var hand = MemoryMarshal.Read<NativeHandState>(bytes);
        if ((hand.Flags & Tracked) == 0 ||
            hand.X is not (>= -1.6f and <= 1.6f) ||
            hand.Y is not (>= -1.6f and <= 1.6f) ||
            hand.Z is not (>= -1.4f and <= -0.08f))
            return default;

        Quaternion local = new(hand.Qx, hand.Qy, hand.Qz, hand.Qw);
        if (local.LengthSquared() is not (>= 0.5f and <= 2f)) return default;

        bool distant = hand.Z < -.72f;
        Vector3 world = headPosition + Vector3.Transform(new Vector3(hand.X, hand.Y, hand.Z), headRotation);
        Quaternion orientation = Quaternion.Normalize(headRotation * local);
        hand.X = world.X; hand.Y = world.Y; hand.Z = world.Z;
        hand.Qx = orientation.X; hand.Qy = orientation.Y; hand.Qz = orientation.Z; hand.Qw = orientation.W;
        hand.Flags &= ButtonMask | OpticalPosition;
        if (distant) hand.Flags |= DistantRotation;
        hand.StickX = float.IsFinite(hand.StickX) ? Math.Clamp(hand.StickX, -1, 1) : 0;
        hand.StickY = float.IsFinite(hand.StickY) ? Math.Clamp(hand.StickY, -1, 1) : 0;
        return hand;
    }

    internal sealed class HandMotion
    {
        private Vector3 _position;
        private Vector3 _velocity;
        private Quaternion _rotation;
        private double _sampleTime = double.NaN;
        private double _lastSeen = double.NegativeInfinity;
        private Quaternion? _suspectRotation;
        private Vector3? _suspectPosition;
        private Vector3? _opticalPosition;
        private Vector3? _coastingPosition;

        public void Reset()
        {
            _velocity = Vector3.Zero;
            _sampleTime = double.NaN;
            _lastSeen = double.NegativeInfinity;
            _suspectRotation = null;
            _suspectPosition = null;
            _opticalPosition = null;
            _coastingPosition = null;
        }

        public void Filter(ref NativeHandState hand, double time, double arrival, double frameIntervalMs = 0)
        {
            double poseHoldMs = Math.Clamp(2 * frameIntervalMs + 25, 280, 395);
            float seconds = (float)((time - _sampleTime) / 1000);
            bool optical = (hand.Flags & OpticalPosition) != 0 && (hand.Flags & Tracked) != 0;
            bool distant = (hand.Flags & DistantRotation) != 0;
            hand.Flags &= ButtonMask;
            if (optical || (hand.Flags & Tracked) == 0)
            {
                // Optical-only and missing observations cannot confirm a gesture.
                // Release this hand's controls immediately while its pose can coast.
                double gapMs = Math.Max(time - _sampleTime, arrival - _lastSeen);
                if (gapMs <= poseHoldMs)
                {
                    float gap = Math.Max(0, (float)(gapMs / 1000));
                    float coast = .045f * (1 - MathF.Exp(-gap / .045f));
                    Vector3 projected = _position + _velocity * coast;
                    if (optical && gapMs is > 0 and <= 205)
                    {
                        var measured = new Vector3(hand.X, hand.Y, hand.Z);
                        // Move only when the image match agrees with the recent world-space hand.
                        // Keep its last measured rotation and original expiry for the pose.
                        if (Vector3.Distance(measured, projected) <= .045f + gap * 1.2f)
                            _opticalPosition = Vector3.Lerp(projected, measured, .85f);
                    }
                    _coastingPosition = _opticalPosition ?? projected;
                    _suspectPosition = null;
                    _suspectRotation = null;
                    hand = new NativeHandState { Flags = Tracked };
                    WritePose(ref hand, _coastingPosition.Value, _rotation);
                }
                else
                {
                    hand = default;
                    Reset();
                }
                return;
            }

            var position = new Vector3(hand.X, hand.Y, hand.Z);
            var rotation = new Quaternion(hand.Qx, hand.Qy, hand.Qz, hand.Qw);
            if (seconds >= 0 && seconds <= poseHoldMs / 1000 && arrival - _lastSeen <= poseHoldMs)
            {
                seconds = Math.Clamp(seconds, 0.006f, 0.15f);
                bool recovering = _coastingPosition.HasValue;
                Vector3 origin = _coastingPosition ?? _position;
                Vector3 movement = position - origin;
                float distance = movement.Length();
                float travelLimit = 0.035f + 4 * seconds;
                if (distance > travelLimit)
                {
                    bool confirmed = false;
                    if (_suspectPosition is Vector3 last) {
                        Vector3 step = position - last;
                        Vector3 prior = last - origin;
                        confirmed = step.Length() <= travelLimit ||
                            (step.Length() <= 0.035f + 8 * seconds &&
                             Vector3.Dot(prior, step) > .70f * prior.Length() * step.Length());
                    }
                    _suspectPosition = position;
                    movement *= confirmed ? Math.Min(1, (0.035f + 8 * seconds) / distance) : 0;
                }
                else _suspectPosition = null;
                float positionAlpha = Blend(seconds, 0.006f + 0.045f / (1 + 3 * distance / seconds));
                if (recovering && distance > 0)
                    positionAlpha = Math.Min(positionAlpha, (.025f + 1.5f * Math.Min(seconds, .055f)) / distance);
                position = origin + movement * positionAlpha;
                Vector3 speed = (position - origin) / seconds;
                float magnitude = speed.Length();
                _velocity = magnitude < .12f ? Vector3.Zero :
                    Vector3.Lerp(_velocity, speed * Math.Min(1, 2.2f / magnitude), Blend(seconds, .025f));

                float angle = Angle(_rotation, rotation);
                float rotationAlpha = Blend(seconds, distant ? 0.033f + 0.042f / (1 + angle / seconds) :
                    0.007f + 0.037f / (1 + 0.7f * angle / seconds));
                // Edge-on palms sometimes produce an isolated reversed normal.
                // Follow a large turn only once another measurement supports it.
                if (angle > 0.28f + (distant ? 6 : 10) * seconds)
                {
                    bool confirmed = _suspectRotation.HasValue && Angle(_suspectRotation.Value, rotation) < 0.32f + 10 * seconds;
                    _suspectRotation = rotation;
                    rotationAlpha = confirmed ? Math.Min(rotationAlpha, 10 * seconds / angle) : 0;
                }
                else _suspectRotation = null;
                if (recovering && angle > 0)
                    rotationAlpha = Math.Min(rotationAlpha, .25f / angle);
                rotation = Quaternion.Normalize(Quaternion.Slerp(_rotation, rotation, rotationAlpha));
            }
            else
            {
                _velocity = Vector3.Zero;
                _suspectPosition = null;
                _suspectRotation = null;
            }
            _position = position;
            _opticalPosition = null;
            _coastingPosition = null;
            _rotation = rotation;
            _sampleTime = time;
            _lastSeen = arrival;
            WritePose(ref hand, position, rotation);
        }

        private static void WritePose(ref NativeHandState hand, Vector3 position, Quaternion rotation)
        {
            hand.X = position.X; hand.Y = position.Y; hand.Z = position.Z;
            hand.Qx = rotation.X; hand.Qy = rotation.Y; hand.Qz = rotation.Z; hand.Qw = rotation.W;
        }

        private static float Blend(float sampleSeconds, float timeConstant) => 1 - MathF.Exp(-sampleSeconds / timeConstant);

        private static float Angle(Quaternion a, Quaternion b) =>
            2 * MathF.Acos(Math.Clamp(MathF.Abs(Quaternion.Dot(a, b)), 0, 1));
    }
}
