using System;
using System.Diagnostics;
using System.Numerics;

namespace AuraVR.Server.Core;

public struct HeadPoseOutput
{
    public Quaternion Rotation;
    public Vector3 Position;
    public Vector3 AngularVelocity;
    public float YawDeg;
    public float PitchDeg;
    public float RollDeg;
    public float DeltaYawDeg;
    public float DeltaPitchDeg;
}

public class HeadTrackingProcessor
{
    private readonly object _lock = new();
    private Quaternion _rawLatest = Quaternion.Identity;
    private Quaternion _smoothed = Quaternion.Identity;
    private Quaternion _yawOffset = Quaternion.Identity;
    private bool _hasSample;
    private float _prevYaw;
    private float _prevPitch;
    private long _lastArrival;
    private double _lastSensorTimeMs = double.NaN;

    public void Reset()
    {
        lock (_lock)
        {
            _hasSample = false;
            _smoothed = Quaternion.Identity;
            _yawOffset = Quaternion.Identity;
            _prevYaw = 0;
            _prevPitch = 0;
            _lastArrival = 0;
            _lastSensorTimeMs = double.NaN;
        }
    }

    public void Recenter()
    {
        lock (_lock)
        {
            if (!_hasSample) return;
            // Extract yaw-only rotation around world Y axis so horizon stays level
            var forward = Vector3.Transform(new Vector3(0, 0, -1), _rawLatest);
            float yaw = MathF.Atan2(-forward.X, -forward.Z);
            _yawOffset = Quaternion.CreateFromAxisAngle(Vector3.UnitY, -yaw);
            _smoothed = Quaternion.Normalize(_yawOffset * _rawLatest);
            ExtractYawPitchRoll(_smoothed, out _prevYaw, out _prevPitch, out _);
        }
    }

    public HeadPoseOutput Update(Quaternion rawPhoneQuat, float smoothing, bool neckModel, double sensorTimeMs = double.NaN)
    {
        lock (_lock)
        {
            if (rawPhoneQuat.LengthSquared() < 0.0001f)
                rawPhoneQuat = Quaternion.Identity;
            else
                rawPhoneQuat = Quaternion.Normalize(rawPhoneQuat);

            bool first = !_hasSample;
            _rawLatest = rawPhoneQuat;
            if (first)
            {
                _hasSample = true;
                // Auto-center initial yaw on first packet
                var fwd = Vector3.Transform(new Vector3(0, 0, -1), rawPhoneQuat);
                float initYaw = MathF.Atan2(-fwd.X, -fwd.Z);
                _yawOffset = Quaternion.CreateFromAxisAngle(Vector3.UnitY, -initYaw);
            }

            Quaternion centered = Quaternion.Normalize(_yawOffset * rawPhoneQuat);
            Quaternion previous = _smoothed;
            long now = Stopwatch.GetTimestamp();
            double sampleSeconds = (sensorTimeMs - _lastSensorTimeMs) / 1000.0;
            if (!double.IsFinite(sampleSeconds) && _lastArrival > 0)
                sampleSeconds = Stopwatch.GetElapsedTime(_lastArrival, now).TotalSeconds;
            _lastArrival = now;
            _lastSensorTimeMs = sensorTimeMs;
            bool canPredict = !first && sampleSeconds is >= 0.002 and <= 0.075;
            float smoothingSeconds = sampleSeconds is > 0 and <= 0.075 ? (float)sampleSeconds : 0.01f;

            // Keep the filter's response consistent with its original 100 Hz tuning.
            float alpha = 1.0f - MathF.Pow(Math.Clamp(smoothing, 0, 0.92f), smoothingSeconds / 0.01f);
            if (first || alpha >= 0.99f)
            {
                _smoothed = centered;
            }
            else
            {
                // Shortest-path SLERP
                if (Quaternion.Dot(_smoothed, centered) < 0f)
                    centered = -centered;
                _smoothed = Quaternion.Normalize(Quaternion.Slerp(_smoothed, centered, alpha));
            }

            // Compute Euler (YXZ: yaw, pitch, roll)
            ExtractYawPitchRoll(_smoothed, out float yawDeg, out float pitchDeg, out float rollDeg);

            float dYaw = first ? 0f : NormalizeAngleDelta(yawDeg - _prevYaw);
            float dPitch = first ? 0f : NormalizeAngleDelta(pitchDeg - _prevPitch);
            _prevYaw = yawDeg;
            _prevPitch = pitchDeg;

            Vector3 pos = new(0f, 1.65f, 0f);
            if (neckModel)
            {
                // Simple anatomical neck pivot (~12cm vertical, 7cm forward to eyes)
                Vector3 headOffset = Vector3.Transform(new Vector3(0f, 0.12f, -0.07f), _smoothed);
                pos = new Vector3(headOffset.X, 1.53f + headOffset.Y, headOffset.Z);
            }

            Vector3 angVel = canPredict ? AngularVelocity(previous, _smoothed, (float)sampleSeconds) : Vector3.Zero;

            return new HeadPoseOutput
            {
                Rotation = _smoothed,
                Position = pos,
                AngularVelocity = angVel,
                YawDeg = yawDeg,
                PitchDeg = pitchDeg,
                RollDeg = rollDeg,
                DeltaYawDeg = dYaw,
                DeltaPitchDeg = dPitch
            };
        }
    }

    private static Vector3 AngularVelocity(Quaternion previous, Quaternion current, float seconds)
    {
        Quaternion delta = Quaternion.Normalize(current * Quaternion.Conjugate(previous));
        if (delta.W < 0) delta = -delta;
        Vector3 axis = new(delta.X, delta.Y, delta.Z);
        float sinHalfAngle = axis.Length();
        if (sinHalfAngle < 1e-6f) return Vector3.Zero;

        const float maxRadiansPerSecond = 20f;
        float speed = 2f * MathF.Atan2(sinHalfAngle, delta.W) / seconds;
        return axis * (Math.Min(speed, maxRadiansPerSecond) / sinHalfAngle);
    }

    public static void ExtractYawPitchRoll(Quaternion q, out float yawDeg, out float pitchDeg, out float rollDeg)
    {
        var fwd = Vector3.Transform(new Vector3(0, 0, -1), q);
        float yaw = MathF.Atan2(-fwd.X, -fwd.Z);
        float pitch = MathF.Asin(Math.Clamp(fwd.Y, -1f, 1f));
        // Roll from projected local right/up
        var rightExpected = Vector3.Cross(fwd, Vector3.UnitY);
        float roll = 0f;
        if (rightExpected.LengthSquared() > 0.001f)
        {
            rightExpected = Vector3.Normalize(rightExpected);
            var localRight = Vector3.Transform(Vector3.UnitX, q);
            var localUpExpected = Vector3.Cross(rightExpected, fwd);
            roll = MathF.Atan2(Vector3.Dot(localRight, localUpExpected), Vector3.Dot(localRight, rightExpected));
        }

        yawDeg = yaw * (180f / MathF.PI);
        pitchDeg = pitch * (180f / MathF.PI);
        rollDeg = roll * (180f / MathF.PI);
    }

    private static float NormalizeAngleDelta(float delta)
    {
        while (delta > 180f) delta -= 360f;
        while (delta < -180f) delta += 360f;
        return delta;
    }
}
