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
    private readonly record struct HeadSample(double ArrivalMs, double SensorMs, Vector3 Position, Quaternion Rotation);
    private readonly Queue<HeadSample> _headHistory = new(HistoryCapacity);
    private readonly HandMotion[] _motion = [new(), new()];
    private HeadSample _latestHead;
    private bool _enabled;

    private static double NowMs => Stopwatch.GetTimestamp() * (1000.0 / Stopwatch.Frequency);

    public void AddHeadPose(HeadPoseOutput pose, double sensorTimeMs)
    {
        if (_headHistory.Count == HistoryCapacity) _headHistory.Dequeue();
        _latestHead = new HeadSample(NowMs, sensorTimeMs, pose.Position, pose.Rotation);
        _headHistory.Enqueue(_latestHead);
    }

    public void Receive(ReadOnlySpan<byte> packet)
    {
        if (packet[1] == 0)
        {
            Disable();
            return;
        }
        if (packet[1] != 1 || _headHistory.Count == 0) return;

        int ageMs = BitConverter.ToUInt16(packet[2..4]);
        if (ageMs > 250) return;
        double now = NowMs;
        double sampleTime = now - ageMs;
        double captureTime = packet.Length == PacketSize ? BitConverter.ToDouble(packet[84..92]) : double.NaN;

        // Camera and gyroscope share the browser clock. Arrival times remain a
        // fallback for older viewers. Keep the last pose when a stationary
        // phone stops emitting orientation events.
        bool useCaptureTime = double.IsFinite(captureTime) && double.IsFinite(_latestHead.SensorMs) &&
            captureTime >= _latestHead.SensorMs - 350 && captureTime <= _latestHead.SensorMs + 75;
        var (position, rotation) = PoseAt(useCaptureTime ? captureTime : sampleTime, useCaptureTime);
        var left = ReadHand(packet[4..44], position, rotation);
        var right = ReadHand(packet[44..84], position, rotation);
        double motionTime = double.IsFinite(captureTime) && captureTime >= 0 ? captureTime : sampleTime;
        _motion[0].Filter(ref left, motionTime, now);
        _motion[1].Filter(ref right, motionTime, now);
        NativeBridge.AuraVR_UpdateHandsAt(1, in left, in right, (uint)ageMs);
        _enabled = true;
    }

    public void Reset()
    {
        Disable();
        _headHistory.Clear();
    }

    private void Disable()
    {
        if (!_enabled) return;
        var empty = new NativeHandState();
        NativeBridge.AuraVR_UpdateHands(0, in empty, in empty);
        foreach (var motion in _motion) motion.Reset();
        _enabled = false;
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

    private static NativeHandState ReadHand(ReadOnlySpan<byte> bytes, Vector3 headPosition, Quaternion headRotation)
    {
        var hand = MemoryMarshal.Read<NativeHandState>(bytes);
        if ((hand.Flags & Tracked) == 0 ||
            hand.X is not (>= -1.6f and <= 1.6f) ||
            hand.Y is not (>= -1.6f and <= 1.6f) ||
            hand.Z is not (>= -1.4f and <= -0.08f))
            return default;

        Quaternion local = new(hand.Qx, hand.Qy, hand.Qz, hand.Qw);
        if (local.LengthSquared() is not (>= 0.5f and <= 2f)) return default;

        Vector3 world = headPosition + Vector3.Transform(new Vector3(hand.X, hand.Y, hand.Z), headRotation);
        Quaternion orientation = Quaternion.Normalize(headRotation * local);
        hand.X = world.X; hand.Y = world.Y; hand.Z = world.Z;
        hand.Qx = orientation.X; hand.Qy = orientation.Y; hand.Qz = orientation.Z; hand.Qw = orientation.W;
        hand.Flags &= ButtonMask;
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

        public void Reset()
        {
            _velocity = Vector3.Zero;
            _sampleTime = double.NaN;
            _lastSeen = double.NegativeInfinity;
            _suspectRotation = null;
            _suspectPosition = null;
        }

        public void Filter(ref NativeHandState hand, double time, double arrival)
        {
            float seconds = (float)((time - _sampleTime) / 1000);
            if ((hand.Flags & Tracked) == 0)
            {
                // A single missed frame needn't make the controller blink.
                // The pose can stay briefly, with every control released.
                if (arrival - _lastSeen <= 95)
                {
                    hand.Flags = Tracked;
                    float gap = Math.Clamp((float)((time - _sampleTime) / 1000), 0, .095f);
                    float coast = .035f * (1 - MathF.Exp(-gap / .035f));
                    WritePose(ref hand, _position + _velocity * coast, _rotation);
                }
                else if (arrival - _lastSeen > 200)
                {
                    Reset();
                }
                return;
            }

            var position = new Vector3(hand.X, hand.Y, hand.Z);
            var rotation = new Quaternion(hand.Qx, hand.Qy, hand.Qz, hand.Qw);
            if (seconds is >= 0 and <= 0.20f && arrival - _lastSeen <= 200)
            {
                seconds = Math.Clamp(seconds, 0.006f, 0.15f);
                Vector3 movement = position - _position;
                float distance = movement.Length();
                float travelLimit = 0.035f + 4 * seconds;
                if (distance > travelLimit)
                {
                    bool confirmed = false;
                    if (_suspectPosition is Vector3 last) {
                        Vector3 step = position - last;
                        Vector3 prior = last - _position;
                        confirmed = step.Length() <= travelLimit ||
                            (step.Length() <= 0.035f + 8 * seconds &&
                             Vector3.Dot(prior, step) > .70f * prior.Length() * step.Length());
                    }
                    _suspectPosition = position;
                    movement *= confirmed ? Math.Min(1, (0.035f + 8 * seconds) / distance) : 0;
                }
                else _suspectPosition = null;
                float positionAlpha = Blend(seconds, 0.006f + 0.045f / (1 + 3 * distance / seconds));
                position = _position + movement * positionAlpha;
                Vector3 speed = (position - _position) / seconds;
                float magnitude = speed.Length();
                _velocity = magnitude < .12f ? Vector3.Zero :
                    Vector3.Lerp(_velocity, speed * Math.Min(1, 2.2f / magnitude), Blend(seconds, .025f));

                float angle = Angle(_rotation, rotation);
                float rotationAlpha = Blend(seconds, 0.007f + 0.037f / (1 + 0.7f * angle / seconds));
                // Edge-on palms sometimes produce an isolated reversed normal.
                // Follow a large turn only once another measurement supports it.
                if (angle > 0.28f + 10 * seconds)
                {
                    bool confirmed = _suspectRotation.HasValue && Angle(_suspectRotation.Value, rotation) < 0.32f + 10 * seconds;
                    _suspectRotation = rotation;
                    rotationAlpha = confirmed ? Math.Min(rotationAlpha, 10 * seconds / angle) : 0;
                }
                else _suspectRotation = null;
                rotation = Quaternion.Normalize(Quaternion.Slerp(_rotation, rotation, rotationAlpha));
            }
            else
            {
                _velocity = Vector3.Zero;
                _suspectPosition = null;
                _suspectRotation = null;
            }
            _position = position;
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
