using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using AuraVR.Server.Core;

namespace AuraVR.Server;

public partial class MainWindow : Window
{
    private readonly AppConfig _config;
    private readonly WebStreamingServer _server;
    private readonly DispatcherTimer _telemetryTimer;
    private bool _loadingUi = true;
    private bool _isRunning;
    private BodyWindow? _bodyWindow;
    private bool _usbQrSelected;
    private string _phoneUrl = "";
    private List<NativeMonitorInfo> _monitors = new();
    private List<WindowEntry> _windows = new();

    private const int HOTKEY_RECENTER = 9001;
    private const int HOTKEY_MOUSELOOK = 9002;
    private const uint MOD_ALT = 0x0001;
    private const uint MOD_CONTROL = 0x0002;
    private const int WM_HOTKEY = 0x0312;

    [DllImport("user32.dll")]
    private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

    [DllImport("user32.dll")]
    private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    public MainWindow()
    {
        InitializeComponent();
        _config = AppConfig.Load();
        _server = new WebStreamingServer(_config);
        _server.OnLog += msg => Dispatcher.BeginInvoke(() => AppendLog(msg));

        PopulateStaticLists();
        LoadConfigIntoUi();
        RefreshNetworkAndQr();
        RefreshTargets();
        RefreshSteamVrStatus();

        _telemetryTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(250) };
        _telemetryTimer.Tick += TelemetryTimer_Tick;
        _telemetryTimer.Start();

        _loadingUi = false;
        AppendLog("Inicia el servidor y escanea el código QR con tu teléfono.");
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        var hwnd = new WindowInteropHelper(this).Handle;
        var source = HwndSource.FromHwnd(hwnd);
        source?.AddHook(WndProc);
        RegisterHotKey(hwnd, HOTKEY_RECENTER, MOD_CONTROL | MOD_ALT, 0x52 /* R */);
        RegisterHotKey(hwnd, HOTKEY_MOUSELOOK, MOD_CONTROL | MOD_ALT, 0x4D /* M */);
    }

    protected override async void OnClosed(EventArgs e)
    {
        _telemetryTimer.Stop();
        var hwnd = new WindowInteropHelper(this).Handle;
        UnregisterHotKey(hwnd, HOTKEY_RECENTER);
        UnregisterHotKey(hwnd, HOTKEY_MOUSELOOK);
        _config.Save();
        await _server.StopAsync();
        base.OnClosed(e);
    }

    private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        if (msg == WM_HOTKEY)
        {
            int id = wParam.ToInt32();
            if (id == HOTKEY_RECENTER)
            {
                _server.RecenterView();
                handled = true;
            }
            else if (id == HOTKEY_MOUSELOOK)
            {
                _config.MouseLookEnabled = !_config.MouseLookEnabled;
                BtnMouseLook.IsChecked = _config.MouseLookEnabled;
                _config.Save();
                AppendLog(_config.MouseLookEnabled ? "Mouse-Look ACTIVADO" : "Mouse-Look PAUSADO");
                handled = true;
            }
        }
        return IntPtr.Zero;
    }

    private void PopulateStaticLists()
    {
        CmbResolution.ItemsSource = AppConfig.ResolutionPresets;
        CmbLensProfile.ItemsSource = AppConfig.LensProfiles;
    }

    private void LoadConfigIntoUi()
    {
        CmbSourceMode.SelectedIndex = (int)_config.SourceMode;
        CmbSbsMode.SelectedIndex = (int)_config.SbsMode;
        CmbResolution.SelectedIndex = Math.Clamp(_config.ResolutionPresetIndex, 0, AppConfig.ResolutionPresets.Count - 1);
        TxtWidth.Text = _config.TargetWidth.ToString();
        TxtHeight.Text = _config.TargetHeight.ToString();

        CmbFps.SelectedValue = _config.TargetFps.ToString();
        if (CmbFps.SelectedIndex < 0) CmbFps.SelectedValue = "60";

        CmbCodec.SelectedIndex = _config.UseH264 ? 0 : 1;
        SldBitrate.Value = _config.BitrateMbps;
        SldJpegQuality.Value = _config.JpegQuality;
        SldSharpness.Value = _config.ViewerSharpness;
        ChkStreamAudio.IsChecked = _config.StreamAudio;
        ChkCameraControllers.IsChecked = _config.AllowCameraControllers;
        SwSpatialTracking.IsChecked = _config.EnableSpatialTracking;
        BtnBody.IsEnabled = _config.SourceMode == CaptureSourceMode.SteamVR;
        SwSpatialTracking.IsEnabled = _config.SourceMode == CaptureSourceMode.SteamVR;

        CmbLensProfile.SelectedIndex = Math.Clamp(_config.LensProfileIndex, 0, AppConfig.LensProfiles.Count - 1);
        SldK1.Value = _config.LensK1;
        SldK2.Value = _config.LensK2;
        SldLensScale.Value = _config.LensScale;
        SldIpd.Value = _config.IpdMm;
        SldVOffset.Value = _config.VerticalOffset;
        SldChroma.Value = _config.ChromaticAberration;

        SldSmooth.Value = _config.GyroSmoothing;
        SldMouseSens.Value = _config.MouseLookSensitivity;
        ChkNeckModel.IsChecked = _config.NeckModelEnabled;
        ChkMouseInvertY.IsChecked = _config.MouseLookInvertY;
        BtnMouseLook.IsChecked = _config.MouseLookEnabled;

        SldSteamFov.Value = _config.SteamVrFovDegrees;
        SldRenderScale.Value = _config.SteamVrRenderScale;

        UpdateSliderLabels();
        UpdateCustomDimensionState();
    }

    private void UpdateSliderLabels()
    {
        LblBitrateVal.Text = $"{(int)SldBitrate.Value} Mbps";
        LblJpegVal.Text = $"{(int)SldJpegQuality.Value}%";
        LblSharpnessVal.Text = $"{(int)SldSharpness.Value}%";
        LblK1.Text = $"{SldK1.Value:0.00}";
        LblK2.Text = $"{SldK2.Value:0.00}";
        LblLensScale.Text = $"{SldLensScale.Value:0.00}";
        LblIpd.Text = $"{SldIpd.Value:0.0}";
        LblVOffset.Text = $"{SldVOffset.Value:+0.000;-0.000;0.000}";
        LblChroma.Text = $"{SldChroma.Value:0.000}";
        LblSmooth.Text = $"{SldSmooth.Value:0.00}";
        LblMouseSens.Text = $"{SldMouseSens.Value:0.0}x";
        LblSteamFov.Text = $"{(int)SldSteamFov.Value}°";
        LblRenderScale.Text = $"{SldRenderScale.Value:0.00}x";
    }

    private void UpdateCustomDimensionState()
    {
        var preset = CmbResolution.SelectedItem as ResolutionPreset;
        bool custom = preset?.IsCustom ?? false;
        TxtWidth.IsEnabled = custom;
        TxtHeight.IsEnabled = custom;
    }

    private void RefreshNetworkAndQr()
    {
        var options = NetworkHelper.GetLocalNetworkOptions();
        CmbNetwork.ItemsSource = options;
        var match = options.FirstOrDefault(o => o.Ip == _config.PreferredIp) ?? options.First();
        CmbNetwork.SelectedItem = match;
        UpdateQrForSelectedIp();
    }

    private void UpdateQrForSelectedIp()
    {
        if (CmbNetwork.SelectedItem is not NetworkEndpointOption opt) return;
        _config.PreferredIp = opt.Ip;
        var host = _usbQrSelected ? "localhost" : opt.Ip;
        var httpsUrl = $"https://{host}:{_config.HttpsPort}";
        var httpUrl = $"http://{host}:{_config.HttpPort}";
        bool forApp = !_usbQrSelected && CmbQrMode.SelectedIndex == 0;
        _phoneUrl = _usbQrSelected ? httpUrl : _server.BuildViewerPairingUrl(httpsUrl, forApp);
        bool ready = !forApp || _phoneUrl.StartsWith("auravr://", StringComparison.Ordinal);
        TxtHttpsUrl.Text = ready ? _phoneUrl : "";
        TxtHttpsUrl.Visibility = ready ? Visibility.Visible : Visibility.Collapsed;
        TxtHttpUrl.Text = httpUrl;
        TxtHttpUrl.Visibility = forApp || _usbQrSelected ? Visibility.Collapsed : Visibility.Visible;
        QrFrame.Visibility = ready ? Visibility.Visible : Visibility.Collapsed;
        ImgQr.Source = ready ? NetworkHelper.GenerateQrCode(_phoneUrl) : null;
        BtnCopyUrl.IsEnabled = ready;
        TxtQrHint.Text = !ready ? (_isRunning ? "Elige la dirección Wi-Fi o LAN de la PC." : "Inicia el servidor para mostrar el QR de la app.")
            : _usbQrSelected ? "Conecta el cable con el túnel ADB activo."
            : forApp ? "En AuraVR Android, pulsa «Escanear QR de la PC»." : "Escanea el QR para abrir el visor web.";
    }

    private void CmbQrMode_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_loadingUi) return;
        _usbQrSelected = false;
        UpdateQrForSelectedIp();
    }

    private void RefreshTargets()
    {
        _loadingUi = true;
        try
        {
            if (CmbSourceMode.SelectedIndex == (int)CaptureSourceMode.Window)
            {
                LblTargetPicker.Text = "Ventana de Juego:";
                _windows = NativeBridge.GetOpenWindows();
                CmbTargetPicker.ItemsSource = _windows;
                if (_windows.Count > 0) CmbTargetPicker.SelectedIndex = 0;
                CmbTargetPicker.IsEnabled = true;
            }
            else if (CmbSourceMode.SelectedIndex == (int)CaptureSourceMode.Desktop)
            {
                LblTargetPicker.Text = "Monitor / Pantalla:";
                _monitors = NativeBridge.GetMonitors();
                CmbTargetPicker.ItemsSource = _monitors.Select(m => m.DisplayName).ToList();
                if (_monitors.Count > 0)
                    CmbTargetPicker.SelectedIndex = Math.Clamp(_config.MonitorIndex, 0, _monitors.Count - 1);
                CmbTargetPicker.IsEnabled = true;
            }
            else
            {
                LblTargetPicker.Text = "Origen SteamVR:";
                CmbTargetPicker.ItemsSource = new[] { "Driver Virtual Display AuraVR (Auto)" };
                CmbTargetPicker.SelectedIndex = 0;
                CmbTargetPicker.IsEnabled = false;
            }
        }
        finally
        {
            _loadingUi = false;
        }
    }

    private void RefreshSteamVrStatus()
    {
        var st = SteamVRManager.GetStatus();
        if (!st.SteamVRFound)
        {
            LblSteamVrStatus.Text = "SteamVR no encontrado. Aún puedes usar el modo Monitor o Ventana de Juego a 2K.";
            return;
        }
        var reg = st.DriverRegistered ? "Registrado" : "No registrado";
        var forced = st.DriverForced ? "Activo (auravr)" : $"Otro ({(string.IsNullOrEmpty(st.CurrentForcedDriver) ? "Auto" : st.CurrentForcedDriver)})";
        LblSteamVrStatus.Text = $"SteamVR: {st.SteamVRPath}\nEstado Driver: {reg} · ForcedDriver: {forced}";
    }

    private async void BtnPower_Click(object sender, RoutedEventArgs e)
    {
        BtnPower.IsEnabled = false;
        try
        {
            if (!_isRunning)
            {
                await StartStreamingAsync();
            }
            else
            {
                _bodyWindow?.Close();
                await _server.StopAsync();
                _isRunning = false;
                UpdateQrForSelectedIp();
                BtnPower.Content = "▶  INICIAR SERVIDOR VR";
                BtnPower.Background = new SolidColorBrush(Color.FromRgb(16, 185, 129));
                StatusBadge.Background = new SolidColorBrush(Color.FromRgb(31, 41, 55));
                StatusBadgeText.Text = "DETENIDO";
                StatusBadgeText.Foreground = new SolidColorBrush(Color.FromRgb(148, 163, 184));
            }
        }
        catch (Exception ex)
        {
            AppendLog($"ERROR: {ex.Message}");
            System.Windows.MessageBox.Show(ex.Message, "AuraVR 2K", MessageBoxButton.OK, MessageBoxImage.Error);
        }
        finally
        {
            BtnPower.IsEnabled = true;
        }
    }

    private async Task StartStreamingAsync()
    {
        SyncConfigFromUi();
        if (_isRunning) return;
        await _server.StartAsync();
        _isRunning = true;
        UpdateQrForSelectedIp();
        BtnPower.Content = "■  DETENER SERVIDOR";
        BtnPower.Background = new SolidColorBrush(Color.FromRgb(239, 68, 68));
        StatusBadge.Background = new SolidColorBrush(Color.FromRgb(6, 78, 59));
        StatusBadgeText.Text = "EN VIVO";
        StatusBadgeText.Foreground = new SolidColorBrush(Color.FromRgb(110, 231, 183));
    }

    private void OpenBodyTracking(object sender, RoutedEventArgs e)
    {
        if (_bodyWindow != null)
        {
            _bodyWindow.WindowState = WindowState.Normal;
            _bodyWindow.Activate();
            return;
        }
        _bodyWindow = new BodyWindow(_server) { Owner = this };
        _bodyWindow.Closed += (_, _) =>
        {
            _bodyWindow = null;
            BodyFeedback.Visibility = Visibility.Collapsed;
            SwSpatialTracking.IsEnabled = _config.SourceMode == CaptureSourceMode.SteamVR;
        };
        _bodyWindow.Show();
    }

    private void TelemetryTimer_Tick(object? sender, EventArgs e)
    {
        if (_bodyWindow != null)
        {
            BodyFeedback.Visibility = Visibility.Visible;
            BodyFeedback.Text = "Webcam · " + _server.BodyStatus;
            SwSpatialTracking.IsEnabled = !_bodyWindow.Tracking;
        }
        var t = _server.GetTelemetry();
        LblFpsEncode.Text = $"{t.ActualFps:0.0} fps · {t.EncodeMs:0.0} ms";
        LblMbps.Text = $"{t.Mbps:0.0} Mbps";
        LblClients.Text = t.ConnectedClients == 1 ? $"1 ({t.LastClientIp})" : $"{t.ConnectedClients} conectados";
        LblRes.Text = t.ActiveWidth == 0 ? "Sin video" : $"{t.ActiveWidth} × {t.ActiveHeight}";
        LblEncoder.Text = t.HardwareEncoder ? $"{t.EncoderName} [HW]" : t.EncoderName;
        LblOrientation.Text = $"{t.YawDeg:+0.0;-0.0;0.0}°  /  {t.PitchDeg:+0.0;-0.0;0.0}°  /  {t.RollDeg:+0.0;-0.0;0.0}°";
        LblSteamVrFrames.Text = !t.IsRunning || _config.SourceMode != CaptureSourceMode.SteamVR
            ? "Selecciona SteamVR como origen e inicia el servidor."
            : !t.SteamVRDriverActive
                ? "Esperando a que SteamVR cargue el visor AuraVR."
                : !t.SteamVRHasFrames
                    ? "Visor detectado. Esperando el primer cuadro de SteamVR."
                    : t.SteamVRWidth == _config.TargetWidth && t.SteamVRHeight == _config.TargetHeight
                        ? $"SteamVR entrega cuadros de {t.SteamVRWidth} × {t.SteamVRHeight}."
                        : $"SteamVR entrega {t.SteamVRWidth} × {t.SteamVRHeight}. Reinicia SteamVR para aplicar la resolución del visor.";
    }

    private void SyncConfigFromUi()
    {
        _config.SourceMode = (CaptureSourceMode)Math.Clamp(CmbSourceMode.SelectedIndex, 0, 2);
        _config.SbsMode = (Sbs3DMode)Math.Clamp(CmbSbsMode.SelectedIndex, 0, 2);

        if (_config.SourceMode == CaptureSourceMode.Desktop)
            _config.MonitorIndex = Math.Max(0, CmbTargetPicker.SelectedIndex);
        else if (_config.SourceMode == CaptureSourceMode.Window)
            _server.SetTargetWindow((CmbTargetPicker.SelectedItem as WindowEntry)?.Hwnd ?? 0);

        _config.ResolutionPresetIndex = Math.Max(0, CmbResolution.SelectedIndex);
        if (int.TryParse(TxtWidth.Text, out int w) && int.TryParse(TxtHeight.Text, out int h))
        {
            _config.TargetWidth = Math.Clamp(w & ~3, 640, 3840);
            _config.TargetHeight = Math.Clamp(h & ~1, 480, 2160);
        }

        if (CmbFps.SelectedItem is ComboBoxItem fpsItem && int.TryParse(fpsItem.Tag?.ToString(), out int fps))
            _config.TargetFps = fps;

        _config.UseH264 = CmbCodec.SelectedIndex == 0;
        _config.BitrateMbps = (int)SldBitrate.Value;
        _config.JpegQuality = (int)SldJpegQuality.Value;
        _config.StreamAudio = ChkStreamAudio.IsChecked == true;
        _config.AllowCameraControllers = ChkCameraControllers.IsChecked == true;
        _config.EnableSpatialTracking = SwSpatialTracking.IsChecked == true;
        BtnBody.IsEnabled = _config.SourceMode == CaptureSourceMode.SteamVR;
        if (!BtnBody.IsEnabled) _bodyWindow?.Close();
        SwSpatialTracking.IsEnabled = BtnBody.IsEnabled && _bodyWindow?.Tracking != true;

        _config.LensProfileIndex = Math.Max(0, CmbLensProfile.SelectedIndex);
        _config.LensK1 = (float)SldK1.Value;
        _config.LensK2 = (float)SldK2.Value;
        _config.LensScale = (float)SldLensScale.Value;
        _config.IpdMm = (float)SldIpd.Value;
        _config.VerticalOffset = (float)SldVOffset.Value;
        _config.ChromaticAberration = (float)SldChroma.Value;

        _config.GyroSmoothing = (float)SldSmooth.Value;
        _config.MouseLookSensitivity = (float)SldMouseSens.Value;
        _config.NeckModelEnabled = ChkNeckModel.IsChecked == true;
        _config.MouseLookInvertY = ChkMouseInvertY.IsChecked == true;
        _config.MouseLookEnabled = BtnMouseLook.IsChecked == true;

        _config.SteamVrFovDegrees = (float)SldSteamFov.Value;
        _config.SteamVrRenderScale = (float)SldRenderScale.Value;

        _config.Save();
        _server.NotifyConfigChanged();
    }

    private void CmbNetwork_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_loadingUi) return;
        _usbQrSelected = false;
        UpdateQrForSelectedIp();
        _config.Save();
    }

    private void AnyVideoSettingChanged(object sender, RoutedEventArgs e)
    {
        if (_loadingUi) return;
        if (sender == CmbSourceMode)
        {
            RefreshTargets();
            // Auto-select Mono->SBS if switching to Monitor/Window, or PassThrough for SteamVR
            _loadingUi = true;
            CmbSbsMode.SelectedIndex = CmbSourceMode.SelectedIndex == 0 ? 0 : 1;
            _loadingUi = false;
        }
        SyncConfigFromUi();
        if (sender == CmbSourceMode) UpdateQrForSelectedIp();
    }

    private void CmbResolution_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_loadingUi) return;
        if (CmbResolution.SelectedItem is ResolutionPreset preset && !preset.IsCustom)
        {
            _loadingUi = true;
            TxtWidth.Text = preset.Width.ToString();
            TxtHeight.Text = preset.Height.ToString();
            _loadingUi = false;
        }
        UpdateCustomDimensionState();
        SyncConfigFromUi();
    }

    private void CustomDim_LostFocus(object sender, RoutedEventArgs e)
    {
        if (_loadingUi) return;
        SyncConfigFromUi();
    }

    private void SldVideo_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_loadingUi) return;
        UpdateSliderLabels();
        SyncConfigFromUi();
    }

    private void SldSharpness_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_loadingUi) return;
        _config.ViewerSharpness = (int)e.NewValue;
        LblSharpnessVal.Text = $"{_config.ViewerSharpness}%";
        _config.Save();
        _server.NotifyViewerSettingsChanged();
    }

    private void CmbLensProfile_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_loadingUi) return;
        if (CmbLensProfile.SelectedItem is LensProfile p && p.Name != "Personalizado")
        {
            _loadingUi = true;
            SldK1.Value = p.K1;
            SldK2.Value = p.K2;
            SldLensScale.Value = p.Scale;
            SldIpd.Value = p.IpdMm;
            SldVOffset.Value = p.VerticalOffset;
            SldChroma.Value = p.ChromaticAberration;
            if (p.FieldOfViewDegrees > 0) SldSteamFov.Value = p.FieldOfViewDegrees;
            _loadingUi = false;
        }
        UpdateSliderLabels();
        SyncConfigFromUi();
    }

    private void SldLens_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_loadingUi) return;
        UpdateSliderLabels();
        SyncConfigFromUi();
    }

    private void SldTracking_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_loadingUi) return;
        UpdateSliderLabels();
        SyncConfigFromUi();
    }

    private void ChkTracking_Changed(object sender, RoutedEventArgs e)
    {
        if (_loadingUi) return;
        SyncConfigFromUi();
    }

    private void SldSteamVr_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_loadingUi) return;
        UpdateSliderLabels();
        SyncConfigFromUi();
    }

    private void BtnRefreshTargets_Click(object sender, RoutedEventArgs e) => RefreshTargets();

    private void BtnRecenter_Click(object sender, RoutedEventArgs e) => _server.RecenterView();

    private void BtnMouseLook_Click(object sender, RoutedEventArgs e)
    {
        _config.MouseLookEnabled = BtnMouseLook.IsChecked == true;
        _config.Save();
        AppendLog(_config.MouseLookEnabled ? "Mouse-Look ACTIVADO" : "Mouse-Look PAUSADO");
    }

    private void BtnCopyUrl_Click(object sender, RoutedEventArgs e)
    {
        Clipboard.SetText(_phoneUrl);
        AppendLog("Enlace del visor copiado.");
    }

    private void BtnAdbUsb_Click(object sender, RoutedEventArgs e)
    {
        var (ok, msg) = NetworkHelper.TryAdbReverse(_config.HttpsPort, _config.HttpPort);
        AppendLog(msg);
        if (ok)
        {
            _usbQrSelected = true;
            UpdateQrForSelectedIp();
        }
        MessageBox.Show(msg, "Conexión USB (ADB)", MessageBoxButton.OK, ok ? MessageBoxImage.Information : MessageBoxImage.Warning);
    }

    private void BtnInstallDriver_Click(object sender, RoutedEventArgs e)
    {
        SyncConfigFromUi();
        var (ok, msg) = SteamVRManager.InstallAndActivateDriver(_config);
        AppendLog(msg);
        RefreshSteamVrStatus();
        MessageBox.Show(msg, "Driver SteamVR", MessageBoxButton.OK, ok ? MessageBoxImage.Information : MessageBoxImage.Error);
    }

    private void BtnRestoreDriver_Click(object sender, RoutedEventArgs e)
    {
        var (ok, msg) = SteamVRManager.RestorePreviousDriver();
        AppendLog(msg);
        RefreshSteamVrStatus();
        MessageBox.Show(msg, "Restaurar SteamVR", MessageBoxButton.OK, ok ? MessageBoxImage.Information : MessageBoxImage.Warning);
    }

    private async void BtnLaunchSteamVr_Click(object sender, RoutedEventArgs e)
    {
        BtnLaunchSteamVr.IsEnabled = false;
        BtnPower.IsEnabled = false;
        try
        {
            var status = SteamVRManager.GetStatus();
            if (!status.DriverRegistered || !status.DriverForced)
                throw new InvalidOperationException("Activa el controlador AuraVR en esta pestaña para continuar.");
            if (SteamVRManager.IsRunning())
                throw new InvalidOperationException("Cierra SteamVR y vuelve a abrirlo desde AuraVR para aplicar la configuración del visor.");
            CmbSourceMode.SelectedIndex = (int)CaptureSourceMode.SteamVR;
            await StartStreamingAsync();
            if (!SteamVRManager.LaunchSteamVR())
                throw new InvalidOperationException("No se pudo iniciar SteamVR.");
            AppendLog("Iniciando SteamVR. Escanea el QR para conectar el visor.");
        }
        catch (Exception ex)
        {
            AppendLog(ex.Message);
            MessageBox.Show(ex.Message, "SteamVR", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        finally
        {
            BtnLaunchSteamVr.IsEnabled = true;
            BtnPower.IsEnabled = true;
        }
    }

    private void AppendLog(string line)
    {
        TxtLogs.AppendText(line + Environment.NewLine);
        TxtLogs.ScrollToEnd();
    }
}
