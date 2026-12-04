using System;
using System.Collections.Generic;
using System.Numerics;

namespace AuraVR.Server.Core;

// Camera and viewer coordinates are right-handed, with +X right, +Y up and +Z back.
internal readonly record struct SpatialCameraSample(double CaptureMs, uint AgeMicros, Vector3 Position,
    Quaternion Rotation, Vector3 EyesInCamera, Quaternion HeadInCamera)
{
    public const int PacketSize = 72;

    public static bool TryRead(ReadOnlySpan<byte> packet, out SpatialCameraSample sample)
    {
        sample = default;
        if (packet.Length != PacketSize || packet[0] != 0x12 || packet[1] is not (1 or 3)) return false;
        var capture = BitConverter.ToDouble(packet[8..]);
        var age = BitConverter.ToUInt32(packet[4..]);
        Vector3 position = packet[1] == 1 ? ReadVector(packet[16..]) : Vector3.Zero;
        Quaternion camera = ReadRotation(packet[28..]);
        Vector3 offset = ReadVector(packet[44..]);
        Quaternion mount = ReadRotation(packet[56..]);
        if (!double.IsFinite(capture) || capture < 0 || age > 330_000 ||
            !(position.LengthSquared() <= 225) || !(offset.LengthSquared() <= .35f * .35f) ||
            camera.LengthSquared() is not (>= .7f and <= 1.3f) ||
            mount.LengthSquared() is not (>= .7f and <= 1.3f)) return false;
        sample = new(capture, age, position, Quaternion.Normalize(camera), offset, Quaternion.Normalize(mount));
        return true;
    }

    private static Vector3 ReadVector(ReadOnlySpan<byte> bytes) =>
        new(BitConverter.ToSingle(bytes), BitConverter.ToSingle(bytes[4..]), BitConverter.ToSingle(bytes[8..]));

    private static Quaternion ReadRotation(ReadOnlySpan<byte> bytes) =>
        new(BitConverter.ToSingle(bytes), BitConverter.ToSingle(bytes[4..]),
            BitConverter.ToSingle(bytes[8..]), BitConverter.ToSingle(bytes[12..]));
}

internal readonly record struct SpatialHeadSample(HeadPoseOutput Head, HeadPoseOutput Camera,
    Vector3 LinearVelocity);

internal sealed class SpatialHeadTracking
{
    private static readonly Vector3 EyeOrigin = new(0f, 1.65f, 0f);
    private Vector3 _sourceOrigin;
    private Quaternion _sourceToTracking;
    private Vector3 _trackingOrigin = EyeOrigin;
    private Vector3 _cameraPosition;
    private Quaternion _cameraRotation;
    private Vector3 _eyesInCamera;
    private Quaternion _headInCamera;
    private Quaternion _gyroToTracking = Quaternion.Identity;
    private Vector3? _suspectPosition;
    private Quaternion? _suspectRotation;
    private SpatialHeadSample _latest;
    private double _lastCapture = double.NegativeInfinity;
    private double _lastArrival = double.NegativeInfinity;
    private bool _positionAvailable;
    private bool _hasReference;
    private bool _newSource;
    private readonly Queue<(double Time, Quaternion Rotation)> _gyroSamples = new(32);

    public bool HasPosition(double now) => _positionAvailable && now - _lastArrival <= 260;
    public bool HasReference => _hasReference;

    public void LosePosition() => _positionAvailable = false;
    public void ClearGyro() => _gyroSamples.Clear();

    public void BeginSource()
    {
        _newSource = true;
        _lastCapture = double.NegativeInfinity;
        _suspectPosition = null;
        _suspectRotation = null;
        LosePosition();
    }

    public void AddGyro(Quaternion rotation, double time)
    {
        if (!double.IsFinite(time)) return;
        if (_gyroSamples.Count == 0 && _hasReference)
            _gyroToTracking = Quaternion.Normalize(_latest.Head.Rotation * Quaternion.Conjugate(rotation));
        if (_gyroSamples.Count == 32) _gyroSamples.Dequeue();
        _gyroSamples.Enqueue((time, rotation));
    }

    public void Reset()
    {
        _hasReference = false;
        _positionAvailable = false;
        _newSource = false;
        _lastCapture = _lastArrival = double.NegativeInfinity;
        _suspectPosition = null;
        _suspectRotation = null;
        _gyroSamples.Clear();
    }

    public bool Observe(SpatialCameraSample sample, double now,
        out SpatialHeadSample observed)
    {
        observed = default;
        if (sample.CaptureMs <= _lastCapture) return false;
        bool initialize = _newSource || !_hasReference || sample.EyesInCamera != _eyesInCamera ||
            MathF.Abs(Quaternion.Dot(sample.HeadInCamera, _headInCamera)) < .999996f;
        Quaternion? previousEyeRotation = initialize && _hasReference
            ? Quaternion.Normalize(_cameraRotation * _headInCamera) : null;
        if (initialize)
        {
            var previousHeading = previousEyeRotation is Quaternion previous ? Yaw(previous) : 0;
            _trackingOrigin = _hasReference ? _latest.Head.Position : EyeOrigin;
            _eyesInCamera = sample.EyesInCamera;
            _headInCamera = sample.HeadInCamera;
            _sourceOrigin = sample.Position + Vector3.Transform(_eyesInCamera, sample.Rotation);
            var eyeRotation = Quaternion.Normalize(sample.Rotation * _headInCamera);
            _sourceToTracking = Quaternion.CreateFromAxisAngle(Vector3.UnitY, previousHeading - Yaw(eyeRotation));
            _hasReference = true;
            _newSource = false;
            _suspectPosition = null;
            _suspectRotation = null;
        }
        var position = _trackingOrigin + Vector3.Transform(sample.Position - _sourceOrigin, _sourceToTracking);
        var rotation = Quaternion.Normalize(_sourceToTracking * sample.Rotation);
        var seconds = (float)Math.Clamp((sample.CaptureMs - _lastCapture) / 1000, .008, .15);
        bool resuming = !HasPosition(now);
        var previousHead = _latest.Head;
        if (initialize)
        {
            _cameraRotation = previousEyeRotation is Quaternion previous
                ? Quaternion.Normalize(previous * Quaternion.Conjugate(_headInCamera)) : rotation;
            _cameraPosition = _trackingOrigin - Vector3.Transform(_eyesInCamera, _cameraRotation);
        }
        else
        {
            var movement = position - _cameraPosition;
            float distance = movement.Length();
            float angle = Angle(_cameraRotation, rotation);
            // Require a second consistent observation for a large discontinuity.
            if (distance > .12f + 2.8f * seconds || angle > .30f + 7f * seconds)
            {
                bool confirmed = _suspectPosition is Vector3 prior && _suspectRotation is Quaternion priorRotation &&
                    Vector3.Distance(prior, position) < .14f && Angle(priorRotation, rotation) < .44f;
                _suspectPosition = position;
                _suspectRotation = rotation;
                if (!confirmed) return false;
            }
            else
            {
                _suspectPosition = null;
                _suspectRotation = null;
            }
            float response = resuming ? .12f : .041f;
            float blend = 1 - MathF.Exp(-seconds / response);
            // Start a recovered pose from the last published view. Only measured
            // poses enter the interpolation and a late sample cannot jump a meter.
            float allowedStep = resuming ? .035f + 1.25f * seconds : .065f + 2.0f * seconds;
            _cameraPosition += movement * Math.Min(blend, allowedStep / Math.Max(.001f, distance));
            _cameraRotation = Quaternion.Normalize(Quaternion.Slerp(_cameraRotation, rotation,
                Math.Min(blend, (.05f + 5f * seconds) / Math.Max(.001f, angle))));
        }
        var headRotation = Quaternion.Normalize(_cameraRotation * _headInCamera);
        var headPosition = _cameraPosition + Vector3.Transform(_eyesInCamera, _cameraRotation);
        var angular = initialize || resuming ? Vector3.Zero : AngularVelocity(previousHead.Rotation, headRotation, seconds);
        var velocity = initialize || resuming ? Vector3.Zero : Limit((headPosition - previousHead.Position) / seconds, 4);
        // Android's capture time and the browser's performance clock have
        // different origins. Align both observations on the server timeline.
        var localCapture = now - sample.AgeMicros / 1000.0;
        if (GyroAt(localCapture) is Quaternion gyro)
            _gyroToTracking = Quaternion.Normalize(headRotation * Quaternion.Conjugate(gyro));
        else if (initialize)
            _gyroToTracking = Quaternion.Identity;

        _lastCapture = sample.CaptureMs;
        _lastArrival = localCapture;
        _positionAvailable = true;
        _latest = observed = new(Pose(headPosition, headRotation, angular),
            Pose(_cameraPosition, _cameraRotation, angular), velocity);
        return true;
    }

    private Quaternion? GyroAt(double target)
    {
        (double Time, Quaternion Rotation)? previous = null;
        foreach (var next in _gyroSamples)
        {
            if (next.Time >= target)
            {
                if (previous is { } before && target - before.Time <= 120 && next.Time - target <= 120 &&
                    next.Time > before.Time)
                    return Quaternion.Slerp(before.Rotation, next.Rotation, (float)((target - before.Time) / (next.Time - before.Time)));
                if (next.Time - target <= 120) return next.Rotation;
                return previous is { } recent && target - recent.Time <= 120 ? recent.Rotation : null;
            }
            previous = next;
        }
        return previous is { } prior && target - prior.Time <= 120 ? prior.Rotation : null;
    }

    public SpatialHeadSample Fallback(HeadPoseOutput gyro)
    {
        if (!_hasReference) return new(gyro, gyro, Vector3.Zero);
        var orientation = Quaternion.Normalize(_gyroToTracking * gyro.Rotation);
        var angular = Vector3.Transform(gyro.AngularVelocity, _gyroToTracking);
        var position = _latest.Head.Position;
        _cameraRotation = Quaternion.Normalize(orientation * Quaternion.Conjugate(_headInCamera));
        _cameraPosition = position - Vector3.Transform(_eyesInCamera, _cameraRotation);
        return new(Pose(position, orientation, angular),
            Pose(_cameraPosition, _cameraRotation, angular), Vector3.Zero);
    }

    public SpatialHeadSample Hold()
    {
        var head = Pose(_latest.Head.Position, Quaternion.Normalize(_cameraRotation * _headInCamera), Vector3.Zero);
        return new(head, Pose(_cameraPosition, _cameraRotation, Vector3.Zero), Vector3.Zero);
    }

    // Optional Android gyro already expressed in the current VIO world frame.
    // It can rotate the current view independently of the browser.
    public bool RotateWithoutPosition(SpatialCameraSample sample, out SpatialHeadSample view)
    {
        view = default;
        if (!_hasReference || _newSource || sample.CaptureMs <= _lastCapture) return false;
        LosePosition();
        _lastCapture = sample.CaptureMs;
        _cameraRotation = Quaternion.Normalize(_sourceToTracking * sample.Rotation);
        _cameraPosition = _latest.Head.Position - Vector3.Transform(_eyesInCamera, _cameraRotation);
        view = Hold();
        return true;
    }

    private static HeadPoseOutput Pose(Vector3 position, Quaternion rotation, Vector3 angular)
    {
        HeadTrackingProcessor.ExtractYawPitchRoll(rotation, out float yaw, out float pitch, out float roll);
        return new() { Position = position, Rotation = rotation, AngularVelocity = angular,
            YawDeg = yaw, PitchDeg = pitch, RollDeg = roll };
    }

    private static float Angle(Quaternion a, Quaternion b) =>
        2 * MathF.Acos(Math.Clamp(MathF.Abs(Quaternion.Dot(a, b)), 0, 1));

    private static Vector3 AngularVelocity(Quaternion previous, Quaternion current, float seconds)
    {
        Quaternion delta = Quaternion.Normalize(current * Quaternion.Conjugate(previous));
        if (delta.W < 0) delta = -delta;
        Vector3 axis = new(delta.X, delta.Y, delta.Z);
        float sine = axis.Length();
        return sine < 1e-6f ? Vector3.Zero : axis * (Math.Min(2 * MathF.Atan2(sine, delta.W) / seconds, 20) / sine);
    }

    private static Vector3 Limit(Vector3 value, float maximum) => value * Math.Min(1, maximum / Math.Max(value.Length(), .0001f));

    private static float Yaw(Quaternion rotation)
    {
        var forward = Vector3.Transform(-Vector3.UnitZ, rotation);
        return MathF.Atan2(-forward.X, -forward.Z);
    }
}
