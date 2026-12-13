using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Threading;
using AuraVR.Server.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace AuraVR.Server;

internal sealed class BodyWindow : Window
{
    private readonly string Page = "https://auravr.local/body/index.html?lang=" + UiText.Language;
    private readonly WebStreamingServer _server;
    private readonly WebView2 _view = new();
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromMilliseconds(150) };
    private bool _closed;
    public bool Tracking { get; private set; }

    public BodyWindow(WebStreamingServer server)
    {
        _server = server;
        Title = UiText.T("AuraVR · Seguimiento corporal por webcam");
        Width = 720;
        Height = 760;
        MinWidth = 500;
        MinHeight = 480;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Content = _view;
        Loaded += Initialize;
        _timer.Tick += (_, _) =>
        {
            if (Tracking) _view.CoreWebView2.PostWebMessageAsString(_server.BodyStatus);
        };
    }

    private async void Initialize(object sender, RoutedEventArgs e)
    {
        try
        {
            var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "AuraVR", "Webcam");
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: folder);
            if (_closed) return;
            await _view.EnsureCoreWebView2Async(environment);
            if (_closed) return;
            var core = _view.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping("auravr.local", Path.Combine(AppContext.BaseDirectory, "wwwroot"),
                CoreWebView2HostResourceAccessKind.Deny);
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.NavigationStarting += (_, args) =>
            {
                args.Cancel = args.Uri != Page;
                if (!args.Cancel) StopTracking();
            };
            core.NewWindowRequested += (_, args) => args.Handled = true;
            core.ProcessFailed += (_, _) => { if (!_closed) Close(); };
            core.WebMessageReceived += Receive;
            core.Navigate(Page);
            _timer.Start();
        }
        catch (Exception ex) when (!_closed)
        {
            MessageBox.Show(this, UiText.T("No se pudo abrir la webcam. Comprueba Microsoft Edge WebView2.\n") + ex.Message, Title);
            Close();
        }
        catch (Exception) when (_closed) { }
    }

    private record Message(string Action, TorsoFrame Frame, float Distance, float Torso, double Age, BodyPoint[]? Points,
        bool PhoneHandsOnly = false);

    private void Receive(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (_closed || args.Source != Page) return;
        try
        {
            var message = JsonSerializer.Deserialize<Message>(args.WebMessageAsJson);
            switch (message?.Action)
            {
                case "center" when message.Frame.Valid && message.Distance is >= .5f and <= 6f &&
                                        message.Torso is >= .25f and <= .85f:
                    Tracking = _server.StartBody(message.Frame, message.Distance, message.Torso);
                    _view.CoreWebView2.PostWebMessageAsString(Tracking ? "active" : "busy");
                    break;
                case "frame" when Tracking:
                    _server.ObserveBody(message.Frame, message.Age, message.Points, message.PhoneHandsOnly);
                    break;
                case "stopLimbs":
                    _server.StopLimbs();
                    break;
                case "stop":
                    StopTracking();
                    break;
            }
        }
        catch (JsonException) { }
    }

    private void StopTracking()
    {
        Tracking = false;
        _server.StopBody();
    }

    protected override void OnClosed(EventArgs e)
    {
        _closed = true;
        _timer.Stop();
        StopTracking();
        _view.Dispose();
        base.OnClosed(e);
    }
}
