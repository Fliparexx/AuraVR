using System.Diagnostics;
using System.IO.MemoryMappedFiles;
using System.Numerics;
using System.Runtime.InteropServices;

namespace AuraVR.Server.Core;

internal readonly record struct BodyPoint(float X, float Y, float Z, bool Visible)
{
    // An unmirrored webcam looks towards the player, opposite to the initial gaze.
    public Vector3 Room => new(-X, -Y, Z);
}

[StructLayout(LayoutKind.Sequential)]
internal struct BodyJoint
{
    public uint Valid;
    public Vector3 Position;
    public Quaternion Rotation;
}

internal sealed class LimbTracking
{
    // IPC order: wrists, waist, elbows, knees, feet. Each pair is left then right.
    internal const int Count = 9;
    private readonly BodyJoint[] _poses = new BodyJoint[Count];
    private readonly double[] _last = new double[Count];
    private float _scale;
    private bool _swapSides;

    private void ResolveSides(BodyPoint[] points, Quaternion axes, Quaternion head)
    {
        // Wrist order is allowed to reverse when crossing the arms. Only change
        // anatomical labels when BOTH torso baselines agree, in room coordinates.
        var forward = Vector3.Transform(-Vector3.UnitZ, head);
        var right = Vector3.Cross(forward, Vector3.UnitY);
        if (right.LengthSquared() < .16f) return;
        right = Vector3.Normalize(right);
        float Alignment(int first)
        {
            if (!points[first].Visible && !points[first + 1].Visible) return 0;
            var line = Vector3.Transform(points[first + 1].Room - points[first].Room, axes);
            line.Y = 0;
            if (line.LengthSquared() < .0064f) return 0;
            return Vector3.Dot(Vector3.Normalize(line), right);
        }
        float shoulders = Alignment(11), hips = Alignment(23);
        if (shoulders < -.55f && hips < -.55f) _swapSides = true;
        else if (shoulders > .55f && hips > .55f) _swapSides = false;
    }

    public BodyJoint[] Update(BodyPoint[] points, Vector3 shoulders, Quaternion axes, float torso, double time,
        Quaternion? head = null)
    {
        for (int i = 0; i < Count; i++)
            if (time - _last[i] > 130) _poses[i].Valid = 0;
        if (points.Length != 33) return _poses;
        if (head.HasValue) ResolveSides(points, axes, head.Value);

        var top = (points[11].Room + points[12].Room) / 2;
        var hips = (points[23].Room + points[24].Room) / 2;
        var length = Vector3.Distance(top, hips);
        if (length is not (>= .23f and <= .90f)) return _poses;
        float scale = Math.Clamp(torso / length, .65f, 1.5f);
        _scale = _scale == 0 ? scale : _scale + .06f * (scale - _scale);

        void Observe(int slot, Vector3 point, Quaternion orientation)
        {
            var relative = (point - top) * _scale;
            if (!(relative.LengthSquared() < 5f)) return;
            var target = shoulders + Vector3.Transform(relative, axes);
            var rotation = Quaternion.Normalize(axes * orientation);
            ref var pose = ref _poses[slot];
            float dt = (float)Math.Clamp((time - _last[slot]) / 1000, 0, .1);
            float blend = pose.Valid == 0 ? 1 : 1 - MathF.Exp(-dt / .038f);
            pose.Position = Vector3.Lerp(pose.Position, target, blend);
            pose.Rotation = pose.Valid == 0 ? rotation : Quaternion.Slerp(pose.Rotation, rotation, blend);
            pose.Valid = 1;
            _last[slot] = time;
        }

        var across = points[24].Room - points[23].Room;
        if (_swapSides) across = -across;
        var heading = Quaternion.CreateFromAxisAngle(Vector3.UnitY, MathF.Atan2(-across.Z, across.X));
        if (points[23].Visible || points[24].Visible) Observe(2, hips, heading);

        void Segment(int slot, int parent, int end, Vector3 rest)
        {
            if (!points[end].Visible || !points[parent].Visible) return;
            var axis = points[end].Room - points[parent].Room;
            if (axis.LengthSquared() is not (>= .0025f and <= 1f)) return;
            Observe(slot, points[end].Room, FromTo(rest, Vector3.Normalize(axis)));
        }

        for (int side = 0; side < 2; side++)
        {
            int source = _swapSides ? 1 - side : side;
            Segment(side, 13 + source, 15 + source, -Vector3.UnitZ);
            Segment(3 + side, 11 + source, 13 + source, -Vector3.UnitY);
            Segment(5 + side, 23 + source, 25 + source, -Vector3.UnitY);
            var ankle = points[27 + source];
            if (!ankle.Visible) continue;
            var toe = points[31 + source];
            var forward = toe.Room - ankle.Room;
            var foot = toe.Visible && forward.LengthSquared() is > .0025f and < .25f
                ? FromTo(-Vector3.UnitZ, Vector3.Normalize(forward)) : heading;
            Observe(7 + side, ankle.Room, foot);
        }
        return _poses;
    }

    private static Quaternion FromTo(Vector3 rest, Vector3 direction)
    {
        float dot = Vector3.Dot(rest, direction);
        if (dot < -.9999f) return Quaternion.CreateFromAxisAngle(Vector3.UnitX, MathF.PI);
        return Quaternion.Normalize(new Quaternion(Vector3.Cross(rest, direction), 1 + dot));
    }
}

// Optional side channel. The existing HMD and hand IPC layouts remain independent.
internal sealed class BodyPublisher : IDisposable
{
    internal const string MapName = @"Local\AuraVR_Body_v1";
    internal const int Size = 24 + 32 * LimbTracking.Count;
    private readonly MemoryMappedFile _map = MemoryMappedFile.CreateOrOpen(MapName, Size);
    private readonly MemoryMappedViewAccessor _view;
    private readonly LimbTracking _limbs = new();

    public BodyPublisher() => _view = _map.CreateViewAccessor();

    public int WristMask { get; private set; }
    public double PublishedAtMs { get; private set; }

    public void Publish(BodyPoint[] points, Vector3 shoulders, Quaternion axes, float torso, double time,
        int reservedHands, Quaternion head)
    {
        var joints = _limbs.Update(points, shoulders, axes, torso, time, head);
        // Prevent a second wrist from reaching SteamVR for a phone-owned hand.
        // Do not change the pose history or the elbow and leg trackers.
        WristMask = (int)(joints[0].Valid | (joints[1].Valid << 1)) & ~reservedHands;
        PublishedAtMs = time;
        Write(joints, (long)(time * (Stopwatch.Frequency / 1000.0)), reservedHands);
    }

    private void Write(BodyJoint[]? joints, long timestamp, int reservedHands = 0)
    {
        long writing = _view.ReadInt64(0) | 1;
        _view.Write(0, writing);
        Thread.MemoryBarrier();
        _view.Write(8, timestamp);
        _view.Write(16, joints == null ? 0 : 1);
        _view.Write(20, 0); // Reserved
        if (joints != null)
        {
            _view.WriteArray(24, joints, 0, joints.Length);
            for (int side = 0; side < 2; side++)
                if ((reservedHands & (1 << side)) != 0) _view.Write(24 + side * 32, 0);
        }
        Thread.MemoryBarrier();
        _view.Write(0, writing + 1);
    }

    public void Dispose()
    {
        Write(null, 0);
        _view.Dispose();
        _map.Dispose();
    }
}
