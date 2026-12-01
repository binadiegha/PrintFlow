using System.Runtime.Versioning;
using Microsoft.Win32;

namespace PrintFlow.Server;

/// <summary>
/// Makes the Excel add-in show up for whoever runs the installed service. Excel loads
/// manifests listed under HKCU\...\WEF\Developer when it starts (the same key that
/// `npm start` uses for development).
/// </summary>
[SupportedOSPlatform("windows")]
public static class AddinRegistration
{
    private const string Key = @"Software\Microsoft\Office\16.0\WEF\Developer";

    public static void Register(string addinId, string manifestPath)
    {
        using var key = Registry.CurrentUser.CreateSubKey(Key);
        if (key.GetValue(addinId) as string != manifestPath) key.SetValue(addinId, manifestPath);
    }
}
