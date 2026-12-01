# Run by the uninstaller (elevated). Removes what install.ps1 added outside the program
# folder: the trusted localhost certificate and the add-in registration for this user.
# Templates, history and settings in each user's Documents / AppData are kept.

param([string]$AddinId = "2bd8ba71-e941-4ae0-97fa-1d031ddec065")

$subject = "CN=localhost, O=PrintFlow"
try {
    $store = New-Object System.Security.Cryptography.X509Certificates.X509Store("Root", "LocalMachine")
    $store.Open("ReadWrite")
    foreach ($c in @($store.Certificates | Where-Object Subject -eq $subject)) { $store.Remove($c) }
    $store.Close()
} catch { }

Remove-ItemProperty -Path "HKCU:\Software\Microsoft\Office\16.0\WEF\Developer" -Name $AddinId -ErrorAction SilentlyContinue
