using System.Numerics;

namespace AuraVR.Server.Core;

// Shoulder midpoint in image-height units relative to the optical centre.
// Scale is the projected shoulder-to-hip length corrected for foreshortening.
internal readonly record struct TorsoFrame(float Right, float Up, float Scale)
{
    public bool Valid => Math.Abs(Right) <= 2 && Math.Abs(Up) <= .5f && Scale is >= .085f and <= 1.3f;
}

internal sealed class BodyTracking
{
    private readonly Queue<Vector3> _recent = new();
    private readonly float _focalLength;
    private readonly float _torsoLength;
    private Vector3 _origin;
    private Vector3 _filtered;
    private Quaternion _roomToTracking = Quaternion.Identity;
    private Vector3 _displayed;
    private double _lastDisplay = double.NegativeInfinity;
    private double _last = double.NegativeInfinity;
    private double _lastStep = double.NegativeInfinity;
    private bool _recovering;
    private double _profileAt = double.NegativeInfinity;

    public Vector3 Offset { get; private set; }
    internal float TorsoLength => _torsoLength;
    internal Quaternion Axes => _roomToTracking;
    // The driver starts the eyes at 1.65 m. Approximate the shoulder line 20 cm below.
    internal Vector3 Shoulders => new Vector3(0, 1.45f, 0) + Vector3.Transform(_displayed, _roomToTracking);
    public bool Tracking(double now) => now - _last <= 250 && _recent.Count == 3;

    public BodyTracking(TorsoFrame reference, float distance, float torsoLength)
    {
        if (!reference.Valid || distance is not (>= .5f and <= 6f) || torsoLength is not (>= .25f and <= .85f))
            throw new ArgumentOutOfRangeException(nameof(reference));
        _torsoLength = torsoLength;
        _focalLength = reference.Scale * distance / torsoLength;
        _origin = _filtered = Project(reference);
    }

    private Vector3 Project(TorsoFrame frame)
    {
        float metersPerUnit = _torsoLength / frame.Scale;
        return new Vector3(frame.Right, frame.Up, _focalLength) * metersPerUnit;
    }

    internal void ObserveFacing(BodyPoint[] points, double time)
    {
        if (points.Length != 33) return;
        // Decide from the torso, never from the wrists. A headset can obscure the
        // face and make the pose model reverse both pairs of landmark labels.
        var shoulders = points[12].Room - points[11].Room;
        var hips = points[24].Room - points[23].Room;
        if (shoulders.LengthSquared() < .01f || hips.LengthSquared() < .003f) return;
        _profileAt = Math.Abs(shoulders.Z) > Math.Abs(shoulders.X) &&
                     Math.Abs(hips.Z) > Math.Abs(hips.X) ? time : double.NegativeInfinity;
    }

    internal void RecenterFromViewer(Quaternion? previousRotation, double now)
    {
        // The normal recenter gesture is performed facing the laptop. Make
        // that a new, absolute reference even if the phone started sideways.
        // Retain the room transform for an intentional side-on recenter.
        Recenter(now - _profileAt < 250 ? previousRotation : null);
    }

    internal void ResetAxes()
    {
        _roomToTracking = Quaternion.Identity;
        _profileAt = double.NegativeInfinity;
    }

    public void Recenter(Quaternion? previousRotation = null)
    {
        if (previousRotation is Quaternion rotation)
        {
            var forward = Vector3.Transform(-Vector3.UnitZ, rotation);
            if (forward.X * forward.X + forward.Z * forward.Z > .01f)
                _roomToTracking = Quaternion.Normalize(
                    Quaternion.CreateFromAxisAngle(Vector3.UnitY, MathF.Atan2(forward.X, -forward.Z)) * _roomToTracking);
        }
        else ResetAxes();
        _origin += Offset;
        _filtered = _origin;
        _displayed = Offset = Vector3.Zero;
        _recent.Clear();
    }

    public void Observe(TorsoFrame frame, double time)
    {
        if (!frame.Valid || !double.IsFinite(time) || time <= _last) return;
        var point = Project(frame);
        if (point.Z is < .35f or > 7f || Vector3.Distance(point, _origin) > 4) return;
        if (time - _last > 250)
        {
            _recent.Clear();
            _recovering = true;
        }
        _last = time;
        _recent.Enqueue(point);
        if (_recent.Count < 3) return;
        if (_recent.Count > 3) _recent.Dequeue();
        var samples = _recent.ToArray();
        var a = samples[0];
        var b = samples[1];
        var c = samples[2];
        var median = Vector3.Max(Vector3.Min(a, b), Vector3.Min(Vector3.Max(a, b), c));
        float dt = (float)Math.Clamp((time - _lastStep) / 1000, .001, .08);
        _lastStep = time;
        var delta = median - _filtered;
        float speed = Math.Min(delta.Length() / dt, 2);
        float blend = 1 - MathF.Exp(-dt * (9 + 16 * speed));
        _filtered += delta * new Vector3(blend, blend, 1 - MathF.Exp(-dt * (5 + 11 * speed)));
        var step = _filtered - _origin - Offset;
        if (step.Length() < .045f) _recovering = false;
        if (step.Length() < .006f) return;
        float maxStep = Math.Min(.075f, dt * (_recovering ? .85f : 2.5f));
        Offset += step * Math.Min(1, maxStep / step.Length());
    }

    public SpatialHeadSample Apply(HeadPoseOutput gyro, double now)
    {
        // Interpolate at the gyro cadence. Only explicit recentering rotates the room axes.
        var seconds = (float)Math.Clamp((now - _lastDisplay) / 1000, 0, .1);
        _lastDisplay = now;
        _displayed = Vector3.Lerp(_displayed, Offset, 1 - MathF.Exp(-seconds / .018f));
        gyro.Position += Vector3.Transform(_displayed, _roomToTracking);
        return new(gyro, gyro, Vector3.Zero);
    }
}

public partial class WebStreamingServer
{
    private BodyTracking? _body;
    private BodyPublisher? _bodyPublisher;

    internal void StopLimbs()
    {
        lock (_trackingLock)
        {
            _bodyPublisher?.Dispose();
            _bodyPublisher = null;
        }
    }

    internal bool StartBody(TorsoFrame reference, float distance, float torso)
    {
        lock (_trackingLock)
        {
            if (_vioClient.HasValue || _config.SourceMode != CaptureSourceMode.SteamVR) return false;
            _body = new BodyTracking(reference, distance, torso);
            _spatialHead.Reset();
            _lastNativeRotationMs = double.NegativeInfinity;
            RecenterView(resetBodyAxes: true);
            foreach (var client in _clients.Values) QueueVioStatus(client);
        }
        NotifyViewerSettingsChanged();
        return true;
    }

    internal void ObserveBody(TorsoFrame frame, double ageMs, BodyPoint[]? points = null, bool phoneHandsOnly = false)
    {
        if (ageMs is not (>= 0 and <= 200)) return;
        lock (_trackingLock)
        {
            if (_body == null) return;
            double time = TrackingNowMs - ageMs;
            _body.Observe(frame, time);
            if (points != null) _body.ObserveFacing(points, time);
            if (points == null || !_running || !_body.Tracking(TrackingNowMs) ||
                _lastBrowserGyro == null || TrackingNowMs - _lastBrowserGyroMs > 350) return;
            _bodyPublisher ??= new BodyPublisher();
            int reserved = phoneHandsOnly ? 3 : _cameraHands.ReservedHands(TrackingNowMs);
            _bodyPublisher.Publish(points, _body.Shoulders, _body.Axes, _body.TorsoLength, time, reserved,
                _lastBrowserGyro.Value.Rotation);
        }
    }

    internal string BodyStatus
    {
        get
        {
            lock (_trackingLock)
            {
                if (_body == null) return UiText.T("Sin centrar");
                if (!_body.Tracking(TrackingNowMs)) return UiText.T("Sin posición · busca hombros y caderas");
                var p = _body.Offset * 100;
                var mode = _running && _lastBrowserGyro.HasValue && TrackingNowMs - _lastBrowserGyroMs < 350
                    ? UiText.T("Visor conectado") : UiText.T("Prueba local");
                var now = TrackingNowMs;
                int phone = now - _cameraHands.PublishedAtMs < 420 ? _cameraHands.PublishedMask : 0;
                int pc = _bodyPublisher is { } publisher && now - publisher.PublishedAtMs < 300 ? publisher.WristMask : 0;
                string Source(int bit) => (phone & bit) != 0 ? UiText.T("móvil") : (pc & bit) != 0 ? "PC" : "—";
                return $"{mode} · X {(int)MathF.Round(p.X)}   Y {(int)MathF.Round(p.Y)}   Z {(int)MathF.Round(p.Z)} cm" +
                    $" · {UiText.T("Izq.")} {Source(1)} · {UiText.T("Der.")} {Source(2)}";
            }
        }
    }

    internal void StopBody()
    {
        lock (_trackingLock)
        {
            if (_body == null) return;
            StopLimbs();
            _body = null;
            _cameraHands.Reset(keepConnection: CameraControllersAllowed);
            foreach (var client in _clients.Values) QueueVioStatus(client);
        }
        NotifyViewerSettingsChanged();
    }
}
