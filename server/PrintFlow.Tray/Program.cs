using PrintFlow.Tray;

// PrintFlow.Tray.exe              show the status window (starting the tray if it isn't running)
// PrintFlow.Tray.exe --background start in the tray only (used at sign-in)
// PrintFlow.Tray.exe --start | --stop | --restart   control the service and exit

var command = args.FirstOrDefault()?.ToLowerInvariant();
if (command is "--start" or "--stop" or "--restart")
{
    var svc = new ServiceControl();
    try
    {
        if (command == "--start") svc.Start();
        else if (command == "--stop") svc.Stop();
        else svc.Restart();
        return 0;
    }
    catch (Exception ex)
    {
        Console.Error.WriteLine(ex.Message);
        return 1;
    }
}

// One tray per signed-in user; launching it again opens the running one's window.
using var single = new Mutex(true, @"Local\PrintFlow.Tray", out var first);
using var showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\PrintFlow.Tray.Show");
if (!first)
{
    if (command != "--background") showSignal.Set();
    return 0;
}

ApplicationConfiguration.Initialize();
using var app = new TrayApp(showWindow: command != "--background");
ThreadPool.RegisterWaitForSingleObject(showSignal, (_, _) => app.ShowFromOtherThread(), null, Timeout.Infinite, executeOnlyOnce: false);
Application.Run(app);
return 0;
